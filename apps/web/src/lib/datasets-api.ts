import type {
  DataQualityResponse,
  DatasetRunsResponse,
  DatasetsListResponse,
} from '@/types/dataset'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api').replace(/\/+$/, '')

export class DatasetsApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'DatasetsApiError'
    this.status = status
  }
}

async function fetchJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new DatasetsApiError(
      'Não foi possível conectar à API para consultar linhagem e qualidade dos dados.',
      503,
    )
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  if (!response.ok) {
    let message =
      response.status === 503
        ? 'Serviço de banco de dados temporariamente indisponível. Tente novamente.'
        : `Falha ao consultar dados (HTTP ${response.status}).`
    if (contentType.includes('application/json')) {
      try {
        const body = (await response.json()) as { message?: string | string[] }
        if (Array.isArray(body.message) && body.message.length > 0) {
          message = body.message.join('; ')
        } else if (typeof body.message === 'string' && body.message.trim().length > 0) {
          message =
            response.status === 503 && body.message === 'Database service temporarily unavailable'
              ? 'Serviço de banco de dados temporariamente indisponível. Tente novamente.'
              : body.message
        }
      } catch {
        // Keep fallback
      }
    }
    throw new DatasetsApiError(message, response.status)
  }

  if (!contentType.includes('application/json')) {
    throw new DatasetsApiError(
      'Resposta inesperada da API (esperado JSON). Verifique o proxy da API.',
      response.status,
    )
  }

  return (await response.json()) as T
}

export function fetchDatasetEditions(signal?: AbortSignal): Promise<DatasetsListResponse> {
  return fetchJson<DatasetsListResponse>('/datasets', signal)
}

export function fetchDatasetRuns(
  limit = 20,
  signal?: AbortSignal,
): Promise<DatasetRunsResponse> {
  return fetchJson<DatasetRunsResponse>(`/datasets/runs?limit=${encodeURIComponent(String(limit))}`, signal)
}

export function fetchDatasetQuality(signal?: AbortSignal): Promise<DataQualityResponse> {
  return fetchJson<DataQualityResponse>('/datasets/quality', signal)
}
