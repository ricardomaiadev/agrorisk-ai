import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { QueryResultRow } from 'pg';
import type { AreaGeometry } from '../areas/areas.validation.js';
import { DatabaseService } from '../database/database.service.js';
import {
  layerCatalog,
  type BBox,
  type LayerCatalogDefinition,
  type LayerCatalogItem,
} from './layers.catalog.js';
import { areaBboxSql, layerFeaturesSql } from './layers.sql.js';
import type { LayerFeaturesQuery } from './layers.validation.js';
import { LayersWfsClient, type NormalizedProperties } from './layers.wfs.js';

type SourceStatus = 'available' | 'outside_coverage' | 'bbox_too_large';
type CoverageStatus = 'full' | 'partial' | 'outside_coverage';

interface LayerFeature {
  type: 'Feature';
  id: string;
  geometry: AreaGeometry;
  properties: NormalizedProperties & {
    featureAreaHa: number;
    overlapAreaHa: number | null;
    overlapPct: number | null;
  };
}

interface LayerFeaturesMetadata {
  crs: 'EPSG:4326';
  layerId: LayerCatalogItem['id'];
  layerName: string;
  agency: string;
  protocol: LayerCatalogItem['protocol'];
  attribution: string;
  count: number;
  matchedCount: number | null;
  truncated: boolean;
  sourceStatus: SourceStatus;
  coverageStatus: CoverageStatus;
  sourceMessage: string | null;
  fetchedAt: string;
  cached: boolean;
  invalidGeometriesSkipped: number;
  filters: LayerFeaturesQuery;
}

export interface LayerFeaturesCollection {
  type: 'FeatureCollection';
  bbox?: BBox;
  metadata: LayerFeaturesMetadata;
  features: LayerFeature[];
}

type NormalizedRow = { valid_count: number } & (
  | { idx: null }
  | {
      idx: number;
      output_geom: AreaGeometry;
      bbox: BBox;
      feature_area_ha: number;
      overlap_area_ha: number | null;
      overlap_pct: number | null;
    }
);

export function intersectBbox(a: BBox, b: BBox): BBox | null {
  const minLng = Math.max(a[0], b[0]);
  const minLat = Math.max(a[1], b[1]);
  const maxLng = Math.min(a[2], b[2]);
  const maxLat = Math.min(a[3], b[3]);
  if (minLng >= maxLng || minLat >= maxLat) return null;
  return [minLng, minLat, maxLng, maxLat];
}

export function bboxContains(outer: BBox, inner: BBox): boolean {
  return (
    outer[0] <= inner[0] &&
    outer[1] <= inner[1] &&
    outer[2] >= inner[2] &&
    outer[3] >= inner[3]
  );
}

export function bboxIntersects(a: BBox, b: BBox): boolean {
  return intersectBbox(a, b) !== null;
}

function coverageFor(layer: LayerCatalogDefinition, bbox: BBox) {
  const { coverageBbox, coverageLabel } = layer;
  if (!bboxIntersects(coverageBbox, bbox)) {
    return {
      coverageStatus: 'outside_coverage',
      sourceMessage: `Área fora da cobertura territorial oficial da camada (${coverageLabel}). Não é possível confirmar ausência de ocorrências.`,
    } as const;
  }
  if (!bboxContains(coverageBbox, bbox)) {
    return {
      coverageStatus: 'partial',
      sourceMessage: `Recorte parcialmente fora da cobertura territorial oficial da camada (${coverageLabel}). Não é possível confirmar ausência de ocorrências na parte fora da cobertura.`,
    } as const;
  }
  return { coverageStatus: 'full', sourceMessage: null } as const;
}

@Injectable()
export class LayersService {
  constructor(
    private readonly database: DatabaseService,
    private readonly wfs: LayersWfsClient,
  ) {}

  getCatalog(): LayerCatalogItem[] {
    return layerCatalog.map(({ timeoutMs: _timeoutMs, ...layer }) => layer);
  }

  async getFeatures(
    layer: LayerCatalogDefinition,
    filters: LayerFeaturesQuery,
    includeQueryBbox = false,
  ): Promise<LayerFeaturesCollection & { queryBbox?: BBox | null }> {
    const { bbox, areaId, limit } = filters;
    const aoiSnapshot = areaId ? await this.getAreaSnapshot(areaId) : null;
    const aoiBbox = aoiSnapshot?.bbox ?? null;
    const effectiveBbox =
      aoiBbox && bbox ? intersectBbox(aoiBbox, bbox) : (bbox ?? aoiBbox);

    // Validation guarantees a bbox or an existing AOI. A null intersection
    // between two supplied envelopes still reports the AOI's coverage.
    const coverageBbox = effectiveBbox ?? aoiBbox;
    if (!coverageBbox) throw new Error('Missing validated layer query bounds');
    const metadata: LayerFeaturesMetadata = {
      crs: 'EPSG:4326',
      layerId: layer.id,
      layerName: layer.name,
      agency: layer.agency,
      protocol: layer.protocol,
      attribution: layer.attribution,
      count: 0,
      matchedCount: 0,
      truncated: false,
      sourceStatus: 'available',
      ...coverageFor(layer, coverageBbox),
      fetchedAt: new Date().toISOString(),
      cached: false,
      invalidGeometriesSkipped: 0,
      filters,
    };
    const collection: LayerFeaturesCollection & { queryBbox?: BBox | null } = {
      ...(includeQueryBbox ? { queryBbox: effectiveBbox } : {}),
      type: 'FeatureCollection',
      metadata,
      features: [],
    };
    if (!effectiveBbox) return collection;
    if (metadata.coverageStatus === 'outside_coverage') {
      metadata.sourceStatus = 'outside_coverage';
      return collection;
    }

    const [minLng, minLat, maxLng, maxLat] = effectiveBbox;
    if (Math.max(maxLng - minLng, maxLat - minLat) > layer.maxQuerySpanDeg) {
      metadata.sourceStatus = 'bbox_too_large';
      metadata.sourceMessage = `Recorte acima do limite máximo de ${layer.maxQuerySpanDeg}° para consulta sob demanda desta camada. Aproxime o mapa ou selecione uma área menor.`;
      return collection;
    }

    const { features, matchedCount, fetchedAt, cached } =
      await this.wfs.fetchFeatures(layer, effectiveBbox, limit);
    metadata.matchedCount = matchedCount;
    metadata.fetchedAt = fetchedAt;
    metadata.cached = cached;
    metadata.truncated =
      (matchedCount !== null && matchedCount > features.length) ||
      (matchedCount === null && features.length >= limit);

    const candidates = features.flatMap(({ geometry }, idx) =>
      geometry ? [{ idx, geometry: JSON.stringify(geometry) }] : [],
    );
    metadata.invalidGeometriesSkipped = features.length - candidates.length;
    if (!candidates.length) return collection;

    const params = [JSON.stringify(candidates)];
    if (aoiSnapshot) params.push(aoiSnapshot.geomJson);
    const rows = await this.query<NormalizedRow>(
      layerFeaturesSql(aoiSnapshot !== null),
      params,
    );
    metadata.invalidGeometriesSkipped +=
      candidates.length - (rows[0]?.valid_count ?? 0);

    for (const row of rows) {
      if (row.idx === null) continue;
      const { properties } = features[row.idx];
      collection.features.push({
        type: 'Feature',
        id: `${layer.id}:${properties.featureKey}`,
        geometry: row.output_geom,
        properties: {
          ...properties,
          featureAreaHa: row.feature_area_ha,
          overlapAreaHa: row.overlap_area_ha,
          overlapPct: row.overlap_pct,
        },
      });

      if (!collection.bbox) {
        collection.bbox = [...row.bbox];
      } else {
        const [west, south, east, north] = row.bbox;
        const bounds = collection.bbox;
        bounds[0] = Math.min(bounds[0], west);
        bounds[1] = Math.min(bounds[1], south);
        bounds[2] = Math.max(bounds[2], east);
        bounds[3] = Math.max(bounds[3], north);
      }
    }
    metadata.count = collection.features.length;
    return collection;
  }

  private async getAreaSnapshot(
    areaId: string,
  ): Promise<{ bbox: BBox; geomJson: string }> {
    const [row] = await this.query<{
      id: string;
      bbox: BBox;
      geom_4674_json: string;
    }>(areaBboxSql, [areaId]);
    if (!row) throw new NotFoundException('Area of interest not found');
    return { bbox: row.bbox, geomJson: row.geom_4674_json };
  }

  private async query<Row extends QueryResultRow>(
    sql: string,
    params: readonly unknown[],
  ): Promise<Row[]> {
    try {
      return (await this.database.query<Row>(sql, params)).rows;
    } catch {
      throw new ServiceUnavailableException(
        'Database service temporarily unavailable',
      );
    }
  }
}
