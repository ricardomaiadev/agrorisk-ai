import type {
  AiQueryRequest,
  AiQueryResponse,
  AiStatusResponse,
  AiSynthesisRequest,
  AiSynthesisResponse,
} from '@/types/ai'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api').replace(/\/+$/, '')

export class AiApiError extends Error {
  readonly status: number
  readonly retryAfterSeconds: number | null

  constructor(message: string, status: number, retryAfterSeconds: number | null = null) {
    super(message)
    this.name = 'AiApiError'
    this.status = status
    this.retryAfterSeconds = retryAfterSeconds
  }
}

function isJsonContentType(contentType: string): boolean {
  return contentType.toLowerCase().includes('application/json')
}

function parseRetryAfter(response: Response): number | null {
  const raw = response.headers.get('retry-after')
  if (!raw) return null
  const seconds = Number(raw)
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : null
}

async function parseErrorMessage(
  response: Response,
  fallback: string,
): Promise<{ message: string; retryAfterSeconds: number | null }> {
  const retryAfterSeconds = parseRetryAfter(response)
  if (response.status === 429) {
    return {
      message: retryAfterSeconds
        ? `Limite de consultas à IA atingido. Tente novamente em ${retryAfterSeconds}s.`
        : 'Limite de consultas à IA atingido. Aguarde um instante e tente novamente.',
      retryAfterSeconds,
    }
  }
  if (response.status === 504) {
    return {
      message: 'Tempo limite excedido ao consultar o provedor de IA. Tente novamente.',
      retryAfterSeconds,
    }
  }

  let message =
    response.status === 503
      ? 'Assistente de IA temporariamente indisponível. Tente novamente.'
      : fallback

  const contentType = response.headers.get('content-type') ?? ''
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
  return { message, retryAfterSeconds }
}

export async function fetchAiStatus(signal?: AbortSignal): Promise<AiStatusResponse> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/ai/status`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new AiApiError('Não foi possível consultar o status do assistente de IA.', 503)
  }

  if (!response.ok) {
    const parsed = await parseErrorMessage(
      response,
      `Falha ao consultar status da IA (HTTP ${response.status}).`,
    )
    throw new AiApiError(parsed.message, response.status, parsed.retryAfterSeconds)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!isJsonContentType(contentType)) {
    throw new AiApiError('Resposta inesperada da API ao consultar status da IA (esperado JSON).', response.status)
  }
  const data = (await response.json()) as Partial<AiStatusResponse>
  if (
    !data ||
    typeof data.provider !== 'string' ||
    typeof data.model !== 'string' ||
    !data.rateLimit ||
    !Array.isArray(data.guidedIntents)
  ) {
    throw new AiApiError('Resposta de status da IA inválida.', response.status)
  }
  return data as AiStatusResponse
}

export async function synthesizeRiskAnalysis(
  payload: AiSynthesisRequest,
  signal?: AbortSignal,
): Promise<AiSynthesisResponse> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/ai/synthesize`, {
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
    throw new AiApiError('Não foi possível conectar à API para gerar a síntese de IA.', 503)
  }

  if (!response.ok) {
    const parsed = await parseErrorMessage(
      response,
      `Falha ao gerar síntese executiva (HTTP ${response.status}).`,
    )
    throw new AiApiError(parsed.message, response.status, parsed.retryAfterSeconds)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!isJsonContentType(contentType)) {
    throw new AiApiError('Resposta inesperada da API de síntese de IA (esperado JSON).', response.status)
  }

  const data = (await response.json()) as Partial<AiSynthesisResponse>
  if (
    !data ||
    typeof data.executiveSummary !== 'string' ||
    !data.provider ||
    !data.grounding ||
    !Array.isArray(data.findings) ||
    !Array.isArray(data.coverageAndLimitations) ||
    !Array.isArray(data.recommendedActions) ||
    !Array.isArray(data.citations)
  ) {
    throw new AiApiError('Resposta estruturada da síntese de IA inválida.', response.status)
  }
  return data as AiSynthesisResponse
}

export async function queryRiskAnalysis(
  payload: AiQueryRequest,
  signal?: AbortSignal,
): Promise<AiQueryResponse> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/ai/query`, {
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
    throw new AiApiError('Não foi possível conectar à API para consultar o assistente de IA.', 503)
  }

  if (!response.ok) {
    const parsed = await parseErrorMessage(
      response,
      `Falha ao executar consulta guiada (HTTP ${response.status}).`,
    )
    throw new AiApiError(parsed.message, response.status, parsed.retryAfterSeconds)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!isJsonContentType(contentType)) {
    throw new AiApiError('Resposta inesperada da API de consulta guiada (esperado JSON).', response.status)
  }

  const data = (await response.json()) as Partial<AiQueryResponse>
  if (
    !data ||
    typeof data.answer !== 'string' ||
    typeof data.answeredWithEvidence !== 'boolean' ||
    !data.provider ||
    !data.grounding ||
    !Array.isArray(data.keyPoints) ||
    !Array.isArray(data.coverageAndLimitations) ||
    !Array.isArray(data.citations)
  ) {
    throw new AiApiError('Resposta estruturada da consulta guiada inválida.', response.status)
  }
  return data as AiQueryResponse
}
