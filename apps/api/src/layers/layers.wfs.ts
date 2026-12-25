import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type {
  BBox,
  LayerCatalogDefinition,
  LayerId,
} from './layers.catalog.js';

const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX_ENTRIES = 50;

const allowedProperties = {
  icmbio_ucs_federais: [
    'cd_cnuc',
    'nome_uc',
    'categoria',
    'grupo',
    'esfera',
    'uf',
    'municipio',
    'ha_total',
    'cria_ano',
    'org_gestor',
  ],
  icmbio_embargos: [
    'numero_emb',
    'numero_ai',
    'tipo_infra',
    'nome_uc',
    'cnuc',
    'municipio',
    'uf',
    'data',
    'ano',
    'julgamento',
    'area',
    'processo',
  ],
  inpe_deter_amz: [
    'gid',
    'classname',
    'view_date',
    'publish_month',
    'sensor',
    'satellite',
    'municipality',
    'mun_geocod',
    'uf',
    'uc',
    'areamunkm',
    'areauckm',
  ],
} as const satisfies Record<LayerId, readonly string[]>;

type Attribute = string | number | null;
type Position = [number, number] | [number, number, number];
type PolygonalGeometry =
  | { type: 'Polygon'; coordinates: Position[][] }
  | { type: 'MultiPolygon'; coordinates: Position[][][] };

export interface NormalizedProperties {
  layerId: LayerId;
  featureKey: string;
  title: string;
  subtitle: string | null;
  category: string | null;
  status: string | null;
  stateAbbr: string | null;
  municipality: string | null;
  referenceDate: string | null;
  reportedAreaHa: number | null;
  attributes: Record<string, Attribute>;
}

interface UpstreamFeature {
  geometry: PolygonalGeometry | null;
  properties: NormalizedProperties;
}

export interface UpstreamFeatures {
  features: UpstreamFeature[];
  matchedCount: number | null;
  fetchedAt: string;
  cached: boolean;
}

interface CacheEntry {
  expiresAt: number;
  result: Omit<UpstreamFeatures, 'cached'>;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
}

function asNumber(value: Attribute | undefined): number | null {
  if (value == null || (typeof value === 'string' && !value.trim()))
    return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function normalizeUpstreamProperties(
  layerId: LayerId,
  featureId: string | number,
  rawProps: unknown,
): NormalizedProperties {
  const raw = asRecord(rawProps) ?? {};
  const attributes: Record<string, Attribute> = {};
  for (const key of allowedProperties[layerId]) {
    if (!Object.hasOwn(raw, key)) continue;
    const value = raw[key];
    if (
      value === null ||
      typeof value === 'string' ||
      (typeof value === 'number' && Number.isFinite(value))
    ) {
      attributes[key] = value;
    }
  }
  const label = (key: string) => {
    const value = attributes[key];
    return value == null ? null : String(value).trim() || null;
  };
  const featureKey = String(featureId);
  const base = { layerId, featureKey, attributes, stateAbbr: label('uf') };

  switch (layerId) {
    case 'icmbio_ucs_federais':
      return {
        ...base,
        title: label('nome_uc') ?? featureKey,
        subtitle: label('categoria') ?? label('grupo'),
        category: label('categoria'),
        status: label('grupo'),
        municipality: label('municipio'),
        referenceDate: label('cria_ano'),
        reportedAreaHa: asNumber(attributes.ha_total),
      };
    case 'icmbio_embargos': {
      const number = label('numero_emb');
      const name = label('nome_uc');
      return {
        ...base,
        title: number ? `Embargo ${number}` : (name ?? featureKey),
        subtitle: name,
        category: label('tipo_infra'),
        status: label('julgamento'),
        municipality: label('municipio'),
        referenceDate:
          label('data')?.replace(/^(\d{4}-\d{2}-\d{2})Z$/u, '$1') ?? null,
        reportedAreaHa: asNumber(attributes.area),
      };
    }
    case 'inpe_deter_amz': {
      const category = label('classname');
      const municipality = label('municipality');
      const areaKm2 = asNumber(attributes.areamunkm);
      const areaHa = areaKm2 === null ? null : areaKm2 * 100;
      return {
        ...base,
        title: category ?? 'Alerta DETER',
        subtitle:
          [municipality, base.stateAbbr].filter(Boolean).join(' / ') || null,
        category,
        status: label('publish_month'),
        municipality,
        referenceDate: label('view_date'),
        reportedAreaHa:
          areaHa !== null && Number.isFinite(areaHa)
            ? Number(areaHa.toFixed(4))
            : null,
      };
    }
  }
}

function isPosition(value: unknown): value is Position {
  if (!Array.isArray(value) || (value.length !== 2 && value.length !== 3))
    return false;
  const [lng, lat, altitude]: unknown[] = value;
  return (
    typeof lng === 'number' &&
    lng >= -180 &&
    lng <= 180 &&
    typeof lat === 'number' &&
    lat >= -90 &&
    lat <= 90 &&
    (value.length === 2 || Number.isFinite(altitude))
  );
}

function isRing(value: unknown): value is Position[] {
  if (!Array.isArray(value) || value.length < 4) return false;
  const positions: unknown[] = Array.from(value);
  if (!positions.every(isPosition)) return false;
  const first = positions[0];
  const last = positions[positions.length - 1];
  return first[0] === last[0] && first[1] === last[1];
}

function isPolygon(value: unknown): value is Position[][] {
  return (
    Array.isArray(value) && value.length > 0 && Array.from(value).every(isRing)
  );
}

export function isValidPolygonalGeometry(
  value: unknown,
): value is PolygonalGeometry {
  const geometry = asRecord(value);
  if (!geometry) return false;
  const { type, coordinates } = geometry;
  if (type === 'Polygon') return isPolygon(coordinates);
  return (
    type === 'MultiPolygon' &&
    Array.isArray(coordinates) &&
    coordinates.length > 0 &&
    Array.from(coordinates).every(isPolygon)
  );
}

@Injectable()
export class LayersWfsClient {
  private readonly cache = new Map<string, CacheEntry>();

  clearCache(): void {
    this.cache.clear();
  }

  async fetchFeatures(
    layer: LayerCatalogDefinition,
    bbox: BBox,
    limit: number,
  ): Promise<UpstreamFeatures> {
    const key = `${layer.id}:${bbox.join(',')}:${limit}`;
    const entry = this.cache.get(key);
    if (entry && entry.expiresAt > Date.now())
      return { ...entry.result, cached: true };
    this.cache.delete(key);

    try {
      const url = new URL(layer.serviceUrl);
      url.search = new URLSearchParams({
        service: 'WFS',
        version: '2.0.0',
        request: 'GetFeature',
        typeNames: layer.typeName,
        outputFormat: 'application/json',
        srsName: 'EPSG:4326',
        count: String(limit),
        bbox: `${bbox.join(',')},EPSG:4326`,
      }).toString();

      const response = await globalThis.fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/geo+json, application/json' },
        signal: AbortSignal.timeout(layer.timeoutMs),
      });
      const contentType = response.headers
        .get('content-type')
        ?.split(';', 1)[0]
        .trim()
        .toLowerCase();
      if (
        !response.ok ||
        response.status !== 200 ||
        (contentType !== 'application/json' &&
          contentType !== 'application/geo+json')
      ) {
        throw new Error('Unexpected WFS response');
      }

      const payload = asRecord(await response.json());
      if (
        payload?.type !== 'FeatureCollection' ||
        !Array.isArray(payload.features)
      ) {
        throw new Error('Invalid WFS feature collection');
      }
      const features = (payload.features as unknown[]).map(
        (value, idx): UpstreamFeature => {
          const feature = asRecord(value);
          const rawId = feature?.id;
          const id =
            typeof rawId === 'number' || (typeof rawId === 'string' && rawId)
              ? rawId
              : `feature-${idx}`;
          const rawGeometry = asRecord(feature?.geometry);
          const geometry = {
            type: rawGeometry?.type,
            coordinates: rawGeometry?.coordinates,
          };
          return {
            geometry:
              feature?.type === 'Feature' && isValidPolygonalGeometry(geometry)
                ? geometry
                : null,
            properties: normalizeUpstreamProperties(
              layer.id,
              id,
              feature?.properties,
            ),
          };
        },
      );
      const { numberMatched } = payload;
      const now = Date.now();
      const result = {
        features,
        matchedCount:
          typeof numberMatched === 'number' &&
          Number.isSafeInteger(numberMatched) &&
          numberMatched >= 0
            ? numberMatched
            : null,
        fetchedAt: new Date(now).toISOString(),
      };
      this.cache.set(key, { expiresAt: now + CACHE_TTL_MS, result });
      if (this.cache.size > CACHE_MAX_ENTRIES) {
        const oldest = this.cache.keys().next();
        if (!oldest.done) this.cache.delete(oldest.value);
      }
      return { ...result, cached: false };
    } catch {
      throw new ServiceUnavailableException({
        statusCode: 503,
        error: 'Service Unavailable',
        code: 'UPSTREAM_SOURCE_UNAVAILABLE',
        layerId: layer.id,
        sourceStatus: 'unavailable',
        message:
          'Fonte oficial temporariamente indisponível. Não é possível confirmar ausência de ocorrências.',
      });
    }
  }
}
