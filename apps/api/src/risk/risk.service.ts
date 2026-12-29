import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { QueryResultRow } from 'pg';
import type { AreaGeometry, AreaOrigin } from '../areas/areas.validation.js';
import { DatabaseService } from '../database/database.service.js';
import {
  layerCatalog,
  type BBox,
  type LayerCatalogDefinition,
  type LayerId,
} from '../layers/layers.catalog.js';
import { bboxContains, bboxIntersects } from '../layers/layers.service.js';
import {
  isValidPolygonalGeometry,
  LayersWfsClient,
} from '../layers/layers.wfs.js';
import {
  riskMethodology,
  RISK_METHODOLOGY_VERSION,
  type RiskSeverity,
} from './risk.methodology.js';
import {
  aggregateRisk,
  computeCompleteness,
  normalizeRiskText,
  scoreFactor,
  scoreLayer,
  type RiskCompleteness,
  type RiskLayerStatus,
  type RiskScoreFactor,
} from './risk.scoring.js';
import {
  riskIntersectionsSql,
  riskTargetFromAreaSql,
  riskTargetFromGeometrySql,
} from './risk.sql.js';
import type { RiskAnalyzeRequest } from './risk.validation.js';

export interface RiskLayerResult {
  layerId: LayerId;
  layerName: string;
  shortName: string;
  agency: string;
  attribution: string;
  status: RiskLayerStatus;
  coverageStatus: 'full' | 'partial' | 'outside_coverage';
  truncated: boolean;
  matchedCount: number | null;
  fetchedFeatureCount: number;
  intersectedFeatureCount: number;
  invalidGeometriesSkipped: number;
  overlapAreaHa: number;
  overlapPct: number;
  layerSeverity: Exclude<RiskSeverity, 'inconclusive'> | null;
  points: number;
  cached: boolean;
  fetchedAt: string;
  message: string | null;
}

export interface RiskEvidenceProperties {
  evidenceId: string;
  layerId: LayerId;
  layerShortName: string;
  featureKey: string;
  title: string;
  subtitle: string | null;
  category: string | null;
  status: string | null;
  referenceDate: string | null;
  overlapAreaHa: number;
  overlapPct: number;
  featureAreaHa: number;
  attributes: Record<string, string | number | null>;
}

export interface RiskEvidenceFeature {
  type: 'Feature';
  id: string;
  bbox: BBox;
  geometry: AreaGeometry;
  properties: RiskEvidenceProperties;
}

export interface RiskEvidenceCollection {
  type: 'FeatureCollection';
  bbox?: BBox;
  features: RiskEvidenceFeature[];
}

export interface RiskAnalysisResponse {
  methodologyVersion: typeof RISK_METHODOLOGY_VERSION;
  analyzedAt: string;
  target: {
    mode: 'area' | 'geometry';
    areaId: string | null;
    areaName: string | null;
    origin: AreaOrigin | null;
    areaHa: number;
    bbox: BBox;
  };
  summary: {
    score: number | null;
    severity: RiskSeverity;
    completeness: RiskCompleteness;
    evaluatedLayerCount: number;
    requestedLayerCount: number;
    layersWithOverlaps: number;
    totalEvidenceCount: number;
    totalAffectedAreaHa: number;
    totalAffectedPct: number;
    headline: string;
    confidenceNote: string | null;
  };
  scoreBreakdown: RiskScoreFactor[];
  layers: RiskLayerResult[];
  evidences: RiskEvidenceCollection;
}

interface TargetGeometryRow {
  area_ha: number;
  bbox: BBox;
  geom_4674_json: string;
}

interface SavedTargetRow extends TargetGeometryRow {
  id: string;
  name: string;
  origin: AreaOrigin;
  car_code?: string | null;
}

interface IntersectionRow {
  total_affected_area_ha: number;
  total_affected_pct: number;
  layer_stats: {
    layer_id: LayerId;
    valid_count: number;
    overlap_area_ha: number;
    overlap_pct: number;
  }[];
  evidences: {
    layer_id: LayerId;
    idx: number;
    output_geom: AreaGeometry;
    bbox: BBox;
    feature_area_ha: number;
    overlap_area_ha: number;
    overlap_pct: number;
  }[];
}

type UpstreamResult = Awaited<ReturnType<LayersWfsClient['fetchFeatures']>>;
interface LayerEvaluation {
  result: RiskLayerResult;
  features: UpstreamResult['features'];
  candidates: {
    layer_id: LayerId;
    idx: number;
    geometry: NonNullable<UpstreamResult['features'][number]['geometry']>;
  }[];
}

const layersById = new Map(layerCatalog.map((layer) => [layer.id, layer]));

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function evidenceCollection(
  features: RiskEvidenceFeature[],
): RiskEvidenceCollection {
  features.sort(
    (a, b) =>
      b.properties.overlapAreaHa - a.properties.overlapAreaHa ||
      compareText(a.properties.layerId, b.properties.layerId) ||
      compareText(a.properties.featureKey, b.properties.featureKey),
  );
  const collection: RiskEvidenceCollection = {
    type: 'FeatureCollection',
    features,
  };
  for (const { bbox } of features) {
    const bounds = collection.bbox;
    if (bounds) {
      bounds[0] = Math.min(bounds[0], bbox[0]);
      bounds[1] = Math.min(bounds[1], bbox[1]);
      bounds[2] = Math.max(bounds[2], bbox[2]);
      bounds[3] = Math.max(bounds[3], bbox[3]);
    } else {
      collection.bbox = [...bbox];
    }
  }
  return collection;
}

@Injectable()
export class RiskService {
  constructor(
    private readonly database: DatabaseService,
    private readonly wfs: LayersWfsClient,
  ) {}

  getMethodology() {
    return riskMethodology;
  }

  async analyze(request: RiskAnalyzeRequest): Promise<RiskAnalysisResponse> {
    return (await this.analyzeWithSnapshot(request)).analysis;
  }

  async analyzeWithSnapshot(request: RiskAnalyzeRequest): Promise<{
    analysis: RiskAnalysisResponse;
    geom4674Json: string;
    carCode: string | null;
  }> {
    const { target, geom4674Json, carCode } = await this.resolveTarget(request);
    const attemptedAt = new Date().toISOString();
    const evaluations = await Promise.all(
      request.layerIds.map((id) =>
        this.evaluateLayer(
          layersById.get(id)!,
          target.bbox,
          request.limitPerLayer,
          attemptedAt,
        ),
      ),
    );
    const candidates = evaluations.flatMap(
      (evaluation) => evaluation.candidates,
    );
    let intersections: IntersectionRow | undefined;
    if (candidates.length > 0) {
      [intersections] = await this.query<IntersectionRow>(
        riskIntersectionsSql,
        [geom4674Json, JSON.stringify(candidates)],
      );
    }

    const byLayer = new Map(
      evaluations.map((evaluation) => [evaluation.result.layerId, evaluation]),
    );
    const featuresByLayer = new Map<LayerId, RiskEvidenceFeature[]>(
      evaluations.map(({ result }) => [result.layerId, []]),
    );
    const features = (intersections?.evidences ?? []).map(
      (row): RiskEvidenceFeature => {
        const { result, features } = byLayer.get(row.layer_id)!;
        const {
          featureKey,
          title,
          subtitle,
          category,
          status,
          referenceDate,
          attributes,
        } = features[row.idx].properties;
        const id = `${row.layer_id}:${featureKey}`;
        const feature: RiskEvidenceFeature = {
          type: 'Feature',
          id,
          bbox: row.bbox,
          geometry: row.output_geom,
          properties: {
            evidenceId: id,
            layerId: row.layer_id,
            layerShortName: result.shortName,
            featureKey,
            title,
            subtitle,
            category,
            status,
            referenceDate,
            attributes,
            featureAreaHa: row.feature_area_ha,
            overlapAreaHa: row.overlap_area_ha,
            overlapPct: row.overlap_pct,
          },
        };
        featuresByLayer.get(row.layer_id)!.push(feature);
        return feature;
      },
    );

    const layerStats = new Map(
      intersections?.layer_stats.map((stats) => [stats.layer_id, stats]),
    );
    const factors: RiskScoreFactor[] = [];
    for (const { result, candidates } of evaluations) {
      if (result.status !== 'evaluated') continue;

      const stats = layerStats.get(result.layerId);
      result.invalidGeometriesSkipped +=
        candidates.length - (stats?.valid_count ?? 0);
      result.overlapAreaHa = stats?.overlap_area_ha ?? 0;
      result.overlapPct = stats?.overlap_pct ?? 0;

      const evidence = featuresByLayer.get(result.layerId)!;
      result.intersectedFeatureCount = new Set(
        evidence.map(({ properties }) => properties.featureKey),
      ).size;
      const hasProtecaoIntegral =
        result.layerId === 'icmbio_ucs_federais' &&
        evidence.some(({ properties }) =>
          [properties.status, properties.attributes.grupo].some(
            (value) =>
              typeof value === 'string' &&
              normalizeRiskText(value).includes('protecao integral'),
          ),
        );
      Object.assign(
        result,
        scoreLayer(result.layerId, { ...result, hasProtecaoIntegral }),
      );
      if (result.points > 0)
        factors.push(scoreFactor(result, hasProtecaoIntegral));
    }
    const layers = evaluations.map(({ result }) => result);
    const completeness = computeCompleteness(layers);
    const { scoreBreakdown, ...scoreSummary } = aggregateRisk(
      completeness,
      factors,
    );
    const analysis: RiskAnalysisResponse = {
      methodologyVersion: RISK_METHODOLOGY_VERSION,
      analyzedAt: new Date().toISOString(),
      target,
      summary: {
        ...scoreSummary,
        completeness,
        evaluatedLayerCount: layers.filter(
          (layer) => layer.status === 'evaluated',
        ).length,
        requestedLayerCount: layers.length,
        layersWithOverlaps: factors.length,
        totalEvidenceCount: features.length,
        totalAffectedAreaHa: intersections?.total_affected_area_ha ?? 0,
        totalAffectedPct: intersections?.total_affected_pct ?? 0,
      },
      scoreBreakdown,
      layers,
      evidences: evidenceCollection(features),
    };
    return { analysis, geom4674Json, carCode };
  }

  private async resolveTarget(request: RiskAnalyzeRequest): Promise<{
    target: RiskAnalysisResponse['target'];
    geom4674Json: string;
    carCode: string | null;
  }> {
    if (request.areaId !== undefined) {
      const [row] = await this.query<SavedTargetRow>(riskTargetFromAreaSql, [
        request.areaId,
      ]);
      if (!row) throw new NotFoundException('Area of interest not found');
      return {
        target: {
          mode: 'area',
          areaId: row.id,
          areaName: row.name,
          origin: row.origin,
          areaHa: row.area_ha,
          bbox: row.bbox,
        },
        geom4674Json: row.geom_4674_json,
        carCode: row.car_code ?? null,
      };
    }

    const [row] = await this.query<TargetGeometryRow>(
      riskTargetFromGeometrySql,
      [JSON.stringify(request.geometry)],
    );
    if (!row) throw new BadRequestException('Invalid target geometry');
    return {
      target: {
        mode: 'geometry',
        areaId: null,
        areaName: null,
        origin: null,
        areaHa: row.area_ha,
        bbox: row.bbox,
      },
      geom4674Json: row.geom_4674_json,
      carCode: null,
    };
  }

  private async evaluateLayer(
    layer: LayerCatalogDefinition,
    bbox: BBox,
    limitPerLayer: number | null,
    attemptedAt: string,
  ): Promise<LayerEvaluation> {
    const result: RiskLayerResult = {
      layerId: layer.id,
      layerName: layer.name,
      shortName: layer.shortName,
      agency: layer.agency,
      attribution: layer.attribution,
      status: 'evaluated',
      coverageStatus: 'full',
      truncated: false,
      matchedCount: null,
      fetchedFeatureCount: 0,
      intersectedFeatureCount: 0,
      invalidGeometriesSkipped: 0,
      overlapAreaHa: 0,
      overlapPct: 0,
      layerSeverity: null,
      points: 0,
      cached: false,
      fetchedAt: attemptedAt,
      message: null,
    };
    const evaluation: LayerEvaluation = {
      result,
      features: [],
      candidates: [],
    };
    if (!bboxIntersects(layer.coverageBbox, bbox)) {
      result.status = 'outside_coverage';
      result.coverageStatus = 'outside_coverage';
      result.message = `Área fora da cobertura territorial oficial da camada (${layer.coverageLabel}). Não é possível confirmar ausência de ocorrências.`;
      return evaluation;
    }
    if (!bboxContains(layer.coverageBbox, bbox)) {
      result.coverageStatus = 'partial';
      result.message = `Área parcialmente fora da cobertura territorial oficial da camada (${layer.coverageLabel}).`;
    } else if (layer.coverageScope === 'biome_legal_amazon') {
      result.coverageStatus = 'partial';
      result.message = `Cobertura da camada (${layer.coverageLabel}) verificada apenas pelo envelope retangular da fonte oficial (sem polígono oficial de limite carregado). Zero ocorrências não confirma ausência absoluta fora do recorte efetivo.`;
    }

    const [minLng, minLat, maxLng, maxLat] = bbox;
    if (Math.max(maxLng - minLng, maxLat - minLat) > layer.maxQuerySpanDeg) {
      result.status = 'bbox_too_large';
      result.message = `Área acima do limite de ${layer.maxQuerySpanDeg}° para consulta sob demanda desta camada.`;
      return evaluation;
    }

    const limit = limitPerLayer ?? layer.defaultLimit;
    let upstream: UpstreamResult;
    try {
      upstream = await this.wfs.fetchFeatures(layer, bbox, limit);
    } catch {
      result.status = 'unavailable';
      result.message =
        'Fonte oficial temporariamente indisponível. Não é possível confirmar ausência de ocorrências.';
      return evaluation;
    }

    const { features, matchedCount, fetchedAt, cached } = upstream;
    const candidates = features.flatMap(({ geometry }, idx) =>
      isValidPolygonalGeometry(geometry)
        ? [{ layer_id: layer.id, idx, geometry }]
        : [],
    );
    result.matchedCount = matchedCount;
    result.fetchedFeatureCount = features.length;
    result.fetchedAt = fetchedAt;
    result.cached = cached;
    result.truncated =
      matchedCount === null
        ? features.length >= limit
        : matchedCount > features.length;
    result.invalidGeometriesSkipped = features.length - candidates.length;
    return { result, features, candidates };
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
