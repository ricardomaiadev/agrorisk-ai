import type {
  RiskAnalysisResponse,
  RiskAnalyzeRequest,
  RiskMethodologyResponse,
} from '@/types/risk'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api').replace(/\/+$/, '')

export class RiskApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'RiskApiError'
    this.status = status
  }
}

function isJsonContentType(contentType: string): boolean {
  return contentType.toLowerCase().includes('application/json')
}

async function parseErrorMessage(response: Response): Promise<string> {
  const contentType = response.headers.get('content-type') ?? ''
  let message =
    response.status === 503
      ? 'Serviço de análise temporariamente indisponível. Tente novamente.'
      : `Falha ao executar análise de risco (HTTP ${response.status}).`

  if (isJsonContentType(contentType)) {
    try {
      const payload = (await response.json()) as { message?: string | string[] }
      if (Array.isArray(payload.message) && payload.message.length > 0) {
        message = payload.message.join('; ')
      } else if (typeof payload.message === 'string' && payload.message.trim().length > 0) {
        message =
          response.status === 503 && payload.message === 'Database service temporarily unavailable'
            ? 'Serviço de banco de dados temporariamente indisponível. Tente novamente.'
            : payload.message
      }
    } catch {
      // Keep fallback message
    }
  }
  return message
}

export async function fetchRiskMethodology(
  signal?: AbortSignal,
): Promise<RiskMethodologyResponse> {
  const response = await fetch(`${API_BASE_URL}/risk/methodology`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  })
  if (!response.ok) {
    throw new RiskApiError(await parseErrorMessage(response), response.status)
  }
  const contentType = response.headers.get('content-type') ?? ''
  if (!isJsonContentType(contentType)) {
    throw new RiskApiError(
      'Resposta inesperada da API ao carregar a metodologia de risco (esperado JSON).',
      response.status,
    )
  }
  return (await response.json()) as RiskMethodologyResponse
}

export async function analyzeRisk(
  payload: RiskAnalyzeRequest,
  signal?: AbortSignal,
): Promise<RiskAnalysisResponse> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/risk/analyze`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new RiskApiError(
      'Não foi possível conectar à API para executar a análise de risco.',
      503,
    )
  }

  if (!response.ok) {
    throw new RiskApiError(await parseErrorMessage(response), response.status)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!isJsonContentType(contentType)) {
    throw new RiskApiError(
      'Resposta inesperada da API de análise de risco (esperado JSON).',
      response.status,
    )
  }

  const data = (await response.json()) as Partial<RiskAnalysisResponse>
  if (!data || !data.summary || !Array.isArray(data.layers) || !data.evidences) {
    throw new RiskApiError('Resposta de análise de risco inválida.', response.status)
  }
  return data as RiskAnalysisResponse
}
