import type {
  AreaFeature,
  AreaGeometryInput,
  AreaPreviewFeature,
  AreasFeatureCollection,
  AreasQueryParams,
  CreateAreaPayload,
  UpdateAreaPayload,
} from '@/types/area'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api').replace(/\/+$/, '')

export const MAX_GEOJSON_BYTES = 512 * 1024
export const MAX_GEOJSON_POLYGONS = 100
export const MAX_GEOJSON_RINGS = 250
export const MAX_GEOJSON_POSITIONS = 10_000
export const CANONICAL_CAR_CODE_REGEX = /^[A-Z]{2}-[0-9]{7}-[A-Z0-9]{8,64}$/u

export class AreasApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'AreasApiError'
    this.status = status
  }
}

function byteLengthUtf8(text: string): number {
  return new TextEncoder().encode(text).length
}

function buildQuery(params: AreasQueryParams): string {
  const search = new URLSearchParams()
  if (params.origin) search.set('origin', params.origin)
  if (params.q && params.q.trim().length > 0) search.set('q', params.q.trim())
  if (params.bbox) search.set('bbox', params.bbox.map((v) => String(v)).join(','))
  return search.toString()
}

function isJsonContentType(contentType: string): boolean {
  const normalized = contentType.toLowerCase()
  return normalized.includes('application/geo+json') || normalized.includes('application/json')
}

async function parseErrorMessage(response: Response): Promise<string> {
  const contentType = response.headers.get('content-type') ?? ''
  if (isJsonContentType(contentType)) {
    try {
      const payload = (await response.json()) as { message?: string | string[] }
      if (Array.isArray(payload.message)) return payload.message.join('; ')
      if (typeof payload.message === 'string' && payload.message.trim().length > 0) {
        return payload.message
      }
    } catch {
      // Ignore malformed JSON error bodies
    }
  }
  return `Falha na requisição à API (HTTP ${response.status}).`
}

function assertValidGeoJsonPayload(payload: unknown, expectedType: 'Feature' | 'FeatureCollection') {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Resposta GeoJSON inválida: esperado objeto.')
  }
  const candidate = payload as { type?: unknown; features?: unknown; geometry?: unknown; properties?: unknown }
  if (candidate.type !== expectedType) {
    throw new Error(`Resposta GeoJSON inválida: esperado "${expectedType}".`)
  }
  if (expectedType === 'FeatureCollection' && !Array.isArray(candidate.features)) {
    throw new Error('Resposta GeoJSON inválida: lista de feições ausente.')
  }
  if (expectedType === 'Feature' && (!candidate.geometry || !candidate.properties)) {
    throw new Error('Resposta GeoJSON inválida: geometria ou propriedades ausentes.')
  }
}

async function parseGeoJsonResponse<T>(
  response: Response,
  expectedType: 'Feature' | 'FeatureCollection',
): Promise<T> {
  const contentType = response.headers.get('content-type') ?? ''
  if (!isJsonContentType(contentType)) {
    throw new AreasApiError(
      'Resposta inesperada da API (esperado GeoJSON). Verifique o endereço ou proxy da API.',
      response.status,
    )
  }
  const payload: unknown = await response.json()
  assertValidGeoJsonPayload(payload, expectedType)
  return payload as T
}

export async function fetchAreas(
  params: AreasQueryParams = {},
  signal?: AbortSignal,
): Promise<AreasFeatureCollection> {
  const query = buildQuery(params)
  const url = query ? `${API_BASE_URL}/areas?${query}` : `${API_BASE_URL}/areas`
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/geo+json, application/json' },
    signal,
  })
  if (!response.ok) {
    throw new AreasApiError(await parseErrorMessage(response), response.status)
  }
  return parseGeoJsonResponse<AreasFeatureCollection>(response, 'FeatureCollection')
}

export async function previewAreaGeometry(
  geometry: AreaGeometryInput,
  signal?: AbortSignal,
): Promise<AreaPreviewFeature> {
  const body = JSON.stringify({ geometry })
  if (byteLengthUtf8(body) > MAX_GEOJSON_BYTES) {
    throw new AreasApiError('A geometria excede o limite de 512 KB para envio à API.', 413)
  }
  const response = await fetch(`${API_BASE_URL}/areas/preview`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/geo+json, application/json',
    },
    body,
    signal,
  })
  if (!response.ok) {
    throw new AreasApiError(await parseErrorMessage(response), response.status)
  }
  return parseGeoJsonResponse<AreaPreviewFeature>(response, 'Feature')
}

export async function createArea(
  payload: CreateAreaPayload,
  signal?: AbortSignal,
): Promise<AreaFeature> {
  const body = JSON.stringify(payload)
  if (byteLengthUtf8(body) > MAX_GEOJSON_BYTES) {
    throw new AreasApiError('O cadastro excede o limite de 512 KB para envio à API.', 413)
  }
  const response = await fetch(`${API_BASE_URL}/areas`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/geo+json, application/json',
    },
    body,
    signal,
  })
  if (!response.ok) {
    throw new AreasApiError(await parseErrorMessage(response), response.status)
  }
  return parseGeoJsonResponse<AreaFeature>(response, 'Feature')
}

export async function updateArea(
  id: string,
  payload: UpdateAreaPayload,
  signal?: AbortSignal,
): Promise<AreaFeature> {
  const body = JSON.stringify(payload)
  if (byteLengthUtf8(body) > MAX_GEOJSON_BYTES) {
    throw new AreasApiError('A atualização excede o limite de 512 KB para envio à API.', 413)
  }
  const response = await fetch(`${API_BASE_URL}/areas/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/geo+json, application/json',
    },
    body,
    signal,
  })
  if (!response.ok) {
    throw new AreasApiError(await parseErrorMessage(response), response.status)
  }
  return parseGeoJsonResponse<AreaFeature>(response, 'Feature')
}

export async function deleteArea(id: string, signal?: AbortSignal): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/areas/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    signal,
  })
  if (!response.ok) {
    throw new AreasApiError(await parseErrorMessage(response), response.status)
  }
}

interface GeometryStats {
  polygons: number
  rings: number
  positions: number
}

function isValidPosition(pos: unknown): pos is [number, number] {
  return (
    Array.isArray(pos) &&
    pos.length >= 2 &&
    typeof pos[0] === 'number' &&
    Number.isFinite(pos[0]) &&
    pos[0] >= -180 &&
    pos[0] <= 180 &&
    typeof pos[1] === 'number' &&
    Number.isFinite(pos[1]) &&
    pos[1] >= -90 &&
    pos[1] <= 90
  )
}

function validateLinearRing(ring: unknown, stats: GeometryStats): [number, number][] {
  if (!Array.isArray(ring) || ring.length < 4) {
    throw new Error('Cada anel do polígono deve ter pelo menos 4 coordenadas.')
  }
  stats.rings += 1
  if (stats.rings > MAX_GEOJSON_RINGS) {
    throw new Error(`A geometria excede o limite de ${MAX_GEOJSON_RINGS} anéis.`)
  }
  stats.positions += ring.length
  if (stats.positions > MAX_GEOJSON_POSITIONS) {
    throw new Error(`A geometria excede o limite de ${MAX_GEOJSON_POSITIONS} vértices.`)
  }
  const positions = ring.map((item) => {
    if (!isValidPosition(item)) {
      throw new Error('Coordenada GeoJSON inválida (esperado [lng, lat] em EPSG:4326).')
    }
    return [item[0], item[1]] as [number, number]
  })
  const first = positions[0]
  const last = positions[positions.length - 1]
  if (!first || !last || first[0] !== last[0] || first[1] !== last[1]) {
    throw new Error('O anel do polígono deve estar fechado (primeiro ponto igual ao último).')
  }
  return positions
}

function normalizeGeometry(geom: unknown): AreaGeometryInput {
  if (!geom || typeof geom !== 'object') {
    throw new Error('Geometria GeoJSON ausente ou inválida.')
  }
  const stats: GeometryStats = { polygons: 0, rings: 0, positions: 0 }
  const candidate = geom as { type?: unknown; coordinates?: unknown }
  if (candidate.type === 'Polygon') {
    if (!Array.isArray(candidate.coordinates) || candidate.coordinates.length === 0) {
      throw new Error('Polygon GeoJSON vazio.')
    }
    stats.polygons = 1
    return {
      type: 'Polygon',
      coordinates: candidate.coordinates.map((ring) => validateLinearRing(ring, stats)),
    }
  }
  if (candidate.type === 'MultiPolygon') {
    if (!Array.isArray(candidate.coordinates) || candidate.coordinates.length === 0) {
      throw new Error('MultiPolygon GeoJSON vazio.')
    }
    if (candidate.coordinates.length > MAX_GEOJSON_POLYGONS) {
      throw new Error(`A geometria excede o limite de ${MAX_GEOJSON_POLYGONS} polígonos.`)
    }
    return {
      type: 'MultiPolygon',
      coordinates: candidate.coordinates.map((poly) => {
        if (!Array.isArray(poly) || poly.length === 0) {
          throw new Error('MultiPolygon contém polígono vazio.')
        }
        stats.polygons += 1
        return poly.map((ring) => validateLinearRing(ring, stats))
      }),
    }
  }
  throw new Error('Apenas geometrias Polygon ou MultiPolygon são suportadas.')
}

export interface ParsedGeoJsonImport {
  geometry: AreaGeometryInput
  suggestedName: string | null
  suggestedCarCode: string | null
}

function extractDetectedCarCode(props: Record<string, unknown>): string | null {
  for (const [key, value] of Object.entries(props)) {
    const normalizedKey = key.toLowerCase()
    if (
      (normalizedKey === 'carcode' || normalizedKey === 'cod_imovel') &&
      typeof value === 'string' &&
      value.trim()
    ) {
      return value.trim().toUpperCase()
    }
  }
  return null
}

export function extractGeoJsonPolygon(rawText: string): ParsedGeoJsonImport {
  if (byteLengthUtf8(rawText) > MAX_GEOJSON_BYTES) {
    throw new Error('O conteúdo GeoJSON excede o limite de 512 KB.')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    throw new Error('Arquivo ou texto não é um JSON válido.')
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Conteúdo GeoJSON inválido.')
  }

  const obj = parsed as {
    type?: unknown
    geometry?: unknown
    properties?: Record<string, unknown> | null
    features?: unknown
  }

  if (obj.type === 'Feature') {
    const props = obj.properties ?? {}
    const name =
      typeof props.name === 'string' && props.name.trim()
        ? props.name.trim()
        : typeof props.nome === 'string' && props.nome.trim()
          ? props.nome.trim()
          : null
    const geometry = normalizeGeometry(obj.geometry)
    if (byteLengthUtf8(JSON.stringify(geometry)) > MAX_GEOJSON_BYTES) {
      throw new Error('A geometria serializada excede o limite de 512 KB.')
    }
    return {
      geometry,
      suggestedName: name,
      suggestedCarCode: extractDetectedCarCode(props),
    }
  }

  if (obj.type === 'FeatureCollection') {
    if (!Array.isArray(obj.features) || obj.features.length === 0) {
      throw new Error('FeatureCollection vazia.')
    }
    if (obj.features.length > 1) {
      throw new Error(
        `A FeatureCollection contém ${obj.features.length} feições. Importe uma área por vez (1 feição).`,
      )
    }
    const single = obj.features[0] as {
      type?: unknown
      geometry?: unknown
      properties?: Record<string, unknown> | null
    }
    return extractGeoJsonPolygon(JSON.stringify(single))
  }

  const geometry = normalizeGeometry(parsed)
  if (byteLengthUtf8(JSON.stringify(geometry)) > MAX_GEOJSON_BYTES) {
    throw new Error('A geometria serializada excede o limite de 512 KB.')
  }
  return {
    geometry,
    suggestedName: null,
    suggestedCarCode: null,
  }
}
