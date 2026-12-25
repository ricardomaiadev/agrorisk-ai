import type {
  MunicipalitiesFeatureCollection,
  MunicipalitiesQueryParams,
  MunicipalityFeature,
} from '@/types/municipality'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api').replace(/\/+$/, '')

export class MunicipalitiesApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'MunicipalitiesApiError'
    this.status = status
  }
}

function buildSearchParams(params: MunicipalitiesQueryParams): URLSearchParams {
  const search = new URLSearchParams()

  if (params.state) {
    search.set('state', params.state)
  }
  if (params.year !== undefined) {
    search.set('year', String(params.year))
  }
  if (params.q && params.q.trim().length > 0) {
    search.set('q', params.q.trim())
  }
  if (params.bbox) {
    search.set('bbox', params.bbox.map((value) => value.toFixed(6)).join(','))
  }
  if (params.lng !== undefined && params.lat !== undefined) {
    search.set('lng', String(params.lng))
    search.set('lat', String(params.lat))
  }
  if (params.simplify !== undefined && params.simplify > 0) {
    search.set('simplify', String(params.simplify))
  }

  return search
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as { message?: string | string[] }
    if (Array.isArray(payload.message)) {
      return payload.message.join('; ')
    }
    if (typeof payload.message === 'string' && payload.message.trim().length > 0) {
      return payload.message
    }
  } catch {
    // Ignore non-JSON error bodies
  }
  return `Falha na requisição à API (HTTP ${response.status}).`
}

async function parseGeoJsonResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
  if (
    !contentType.includes('application/geo+json') &&
    !contentType.includes('application/json')
  ) {
    throw new MunicipalitiesApiError(
      'Resposta inesperada da API (esperado GeoJSON). Verifique o endereço ou proxy da API.',
      response.status,
    )
  }

  return (await response.json()) as T
}

export async function fetchMunicipalities(
  params: MunicipalitiesQueryParams = {},
  signal?: AbortSignal,
): Promise<MunicipalitiesFeatureCollection> {
  const query = buildSearchParams(params).toString()
  const url = query ? `${API_BASE_URL}/municipalities?${query}` : `${API_BASE_URL}/municipalities`

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/geo+json, application/json',
    },
    signal,
  })

  if (!response.ok) {
    throw new MunicipalitiesApiError(await parseErrorMessage(response), response.status)
  }

  return parseGeoJsonResponse<MunicipalitiesFeatureCollection>(response)
}

export async function fetchMunicipalityByPoint(
  lng: number,
  lat: number,
  state?: string,
  signal?: AbortSignal,
  preferredIbgeCode?: string | null,
): Promise<MunicipalityFeature | null> {
  const collection = await fetchMunicipalities({ state, lng, lat }, signal)
  if (preferredIbgeCode) {
    const preferred = collection.features.find(
      (feature) => feature.properties.ibgeCode === preferredIbgeCode,
    )
    if (preferred) {
      return preferred
    }
  }
  return collection.features[0] ?? null
}

export async function fetchMunicipalityByIbgeCode(
  ibgeCode: string,
  signal?: AbortSignal,
): Promise<MunicipalityFeature> {
  const response = await fetch(`${API_BASE_URL}/municipalities/${encodeURIComponent(ibgeCode)}`, {
    method: 'GET',
    headers: {
      Accept: 'application/geo+json, application/json',
    },
    signal,
  })

  if (!response.ok) {
    throw new MunicipalitiesApiError(await parseErrorMessage(response), response.status)
  }

  return parseGeoJsonResponse<MunicipalityFeature>(response)
}
