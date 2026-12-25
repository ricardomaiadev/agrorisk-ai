import type {
  LayerCatalogItem,
  LayerFeaturesCollection,
  LayerFeaturesQueryParams,
  LayerId,
  LayersCatalogResponse,
} from '@/types/layer'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api').replace(/\/+$/, '')

const UNAVAILABLE_MESSAGE =
  'Fonte oficial temporariamente indisponível. Não é possível confirmar ausência de ocorrências.'

export class LayersApiError extends Error {
  readonly status: number
  readonly code: string | null
  readonly sourceStatus: 'unavailable' | null

  constructor(
    message: string,
    status: number,
    options?: { code?: string | null; sourceStatus?: 'unavailable' | null },
  ) {
    super(message)
    this.name = 'LayersApiError'
    this.status = status
    this.code = options?.code ?? null
    this.sourceStatus = options?.sourceStatus ?? null
  }
}

function isJsonContentType(contentType: string, allowGeoJson: boolean): boolean {
  const normalized = contentType.toLowerCase()
  if (allowGeoJson && normalized.includes('application/geo+json')) return true
  return normalized.includes('application/json')
}

async function parseErrorResponse(response: Response): Promise<LayersApiError> {
  const contentType = response.headers.get('content-type') ?? ''
  let message =
    response.status === 503
      ? 'Serviço temporariamente indisponível. Tente novamente.'
      : `Falha ao consultar camada socioambiental (HTTP ${response.status}).`
  let code: string | null = null
  let sourceStatus: 'unavailable' | null = null

  if (isJsonContentType(contentType, true)) {
    try {
      const payload = (await response.json()) as {
        message?: string | string[]
        code?: unknown
        sourceStatus?: unknown
      }
      if (Array.isArray(payload.message) && payload.message.length > 0) {
        message = payload.message.join('; ')
      } else if (typeof payload.message === 'string' && payload.message.trim().length > 0) {
        message = payload.message
      }
      if (typeof payload.code === 'string') {
        code = payload.code
      }
      if (payload.sourceStatus === 'unavailable' || payload.code === 'UPSTREAM_SOURCE_UNAVAILABLE') {
        sourceStatus = 'unavailable'
      } else if (response.status === 503 && message === 'Database service temporarily unavailable') {
        message = 'Serviço de banco de dados temporariamente indisponível. Tente novamente.'
      }
    } catch {
      // Keep fallback message on malformed error JSON
    }
  }

  return new LayersApiError(message, response.status, { code, sourceStatus })
}

export async function fetchLayersCatalog(signal?: AbortSignal): Promise<LayerCatalogItem[]> {
  const response = await fetch(`${API_BASE_URL}/layers`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  })
  if (!response.ok) {
    throw await parseErrorResponse(response)
  }
  const contentType = response.headers.get('content-type') ?? ''
  if (!isJsonContentType(contentType, false)) {
    throw new LayersApiError(
      'Resposta inesperada da API ao carregar o catálogo de camadas (esperado JSON).',
      response.status,
    )
  }
  const payload = (await response.json()) as Partial<LayersCatalogResponse>
  if (!payload || !Array.isArray(payload.layers)) {
    throw new LayersApiError('Catálogo de camadas inválido retornado pela API.', response.status)
  }
  return payload.layers
}

function buildFeaturesQuery(params: LayerFeaturesQueryParams): string {
  const search = new URLSearchParams()
  if (params.bbox) {
    search.set('bbox', params.bbox.map((v) => String(v)).join(','))
  }
  if (params.areaId) {
    search.set('areaId', params.areaId)
  }
  if (params.limit !== undefined) {
    search.set('limit', String(params.limit))
  }
  return search.toString()
}

export async function fetchLayerFeatures(
  layerId: LayerId,
  params: LayerFeaturesQueryParams,
  signal?: AbortSignal,
): Promise<LayerFeaturesCollection> {
  const query = buildFeaturesQuery(params)
  const url = `${API_BASE_URL}/layers/${encodeURIComponent(layerId)}/features${query ? `?${query}` : ''}`

  let response: Response
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/geo+json, application/json' },
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new LayersApiError(UNAVAILABLE_MESSAGE, 503, {
      code: 'NETWORK_UNAVAILABLE',
      sourceStatus: 'unavailable',
    })
  }

  if (!response.ok) {
    throw await parseErrorResponse(response)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!isJsonContentType(contentType, true)) {
    throw new LayersApiError(
      'Resposta inesperada da API (esperado GeoJSON). Verifique o endereço ou proxy da API.',
      response.status,
      { sourceStatus: 'unavailable' },
    )
  }

  const payload = (await response.json()) as Partial<LayerFeaturesCollection>
  if (
    !payload ||
    payload.type !== 'FeatureCollection' ||
    !Array.isArray(payload.features) ||
    !payload.metadata
  ) {
    throw new LayersApiError('Resposta GeoJSON de camada inválida.', response.status, {
      sourceStatus: 'unavailable',
    })
  }

  return payload as LayerFeaturesCollection
}
