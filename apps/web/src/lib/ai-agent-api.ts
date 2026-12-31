import type {
  AiConversationDetail,
  AiConversationSummary,
  AiConversationsListResponse,
  AiRunsListResponse,
  AiStreamEvent,
  CreateAiConversationPayload,
  SendConversationMessagePayload,
} from '@/types/ai-agent'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api').replace(/\/+$/, '')

export class AiAgentApiError extends Error {
  readonly status: number
  readonly retryAfterSeconds: number | null

  constructor(message: string, status: number, retryAfterSeconds: number | null = null) {
    super(message)
    this.name = 'AiAgentApiError'
    this.status = status
    this.retryAfterSeconds = retryAfterSeconds
  }
}

function isJsonContentType(contentType: string): boolean {
  return contentType.toLowerCase().includes('application/json')
}

function isSseContentType(contentType: string): boolean {
  return contentType.toLowerCase().includes('text/event-stream')
}

function parseRetryAfter(response: Response): number | null {
  const raw = response.headers.get('retry-after')
  if (!raw) return null
  const seconds = Number(raw)
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : null
}

async function parseError(
  response: Response,
  fallback: string,
): Promise<{ message: string; retryAfterSeconds: number | null }> {
  const retryAfterSeconds = parseRetryAfter(response)
  if (response.status === 403) {
    return {
      message: 'Os endpoints do Assistente IA estão restritos ao ambiente local (localhost).',
      retryAfterSeconds,
    }
  }
  if (response.status === 429) {
    return {
      message: retryAfterSeconds
        ? `Limite de mensagens atingido. Tente novamente em ${retryAfterSeconds}s.`
        : 'Limite de mensagens atingido. Aguarde um instante e tente novamente.',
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
            ? 'Serviço de banco de dados temporariamente indisponível.'
            : payload.message
      }
    } catch {
      // Keep fallback message
    }
  }
  return { message, retryAfterSeconds }
}

async function requestJson<T>(
  path: string,
  options: RequestInit,
  fallbackError: string,
): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers ?? {}),
      },
    })
  } catch (error) {
    if (options.signal?.aborted) throw error
    throw new AiAgentApiError('Não foi possível conectar à API do Assistente IA.', 503)
  }

  if (!response.ok) {
    const parsed = await parseError(response, fallbackError)
    throw new AiAgentApiError(parsed.message, response.status, parsed.retryAfterSeconds)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!isJsonContentType(contentType)) {
    throw new AiAgentApiError('Resposta inesperada da API (esperado JSON).', response.status)
  }
  return (await response.json()) as T
}

export async function listAiConversations(
  limit = 20,
  signal?: AbortSignal,
): Promise<AiConversationsListResponse> {
  const data = await requestJson<Partial<AiConversationsListResponse>>(
    `/ai/conversations?limit=${encodeURIComponent(String(limit))}`,
    { method: 'GET', signal },
    'Falha ao listar conversas de IA.',
  )
  if (!data || !Array.isArray(data.items)) {
    throw new AiAgentApiError('Resposta inválida ao listar conversas.', 500)
  }
  return {
    count: typeof data.count === 'number' ? data.count : data.items.length,
    items: data.items,
  }
}

export async function createAiConversation(
  payload: CreateAiConversationPayload,
  signal?: AbortSignal,
): Promise<AiConversationSummary> {
  return requestJson<AiConversationSummary>(
    '/ai/conversations',
    { method: 'POST', body: JSON.stringify(payload), signal },
    'Falha ao criar conversa com o assistente.',
  )
}

export async function getAiConversation(
  id: string,
  signal?: AbortSignal,
): Promise<AiConversationDetail> {
  const data = await requestJson<Partial<AiConversationDetail>>(
    `/ai/conversations/${encodeURIComponent(id)}`,
    { method: 'GET', signal },
    'Falha ao carregar histórico da conversa.',
  )
  if (!data || typeof data.id !== 'string' || !Array.isArray(data.messages)) {
    throw new AiAgentApiError('Resposta inválida ao carregar conversa.', 500)
  }
  return data as AiConversationDetail
}

export async function deleteAiConversation(id: string, signal?: AbortSignal): Promise<void> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/ai/conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new AiAgentApiError('Não foi possível conectar à API para excluir a conversa.', 503)
  }
  if (!response.ok && response.status !== 204) {
    const parsed = await parseError(response, 'Falha ao excluir conversa.')
    throw new AiAgentApiError(parsed.message, response.status, parsed.retryAfterSeconds)
  }
}

export async function listAiRuns(
  options: { limit?: number; conversationId?: string } = {},
  signal?: AbortSignal,
): Promise<AiRunsListResponse> {
  const params = new URLSearchParams()
  if (options.limit !== undefined) params.set('limit', String(options.limit))
  if (options.conversationId) params.set('conversationId', options.conversationId)
  const qs = params.toString()
  const data = await requestJson<Partial<AiRunsListResponse>>(
    `/ai/runs${qs ? `?${qs}` : ''}`,
    { method: 'GET', signal },
    'Falha ao consultar métricas de execuções de IA.',
  )
  if (!data || !Array.isArray(data.items)) {
    throw new AiAgentApiError('Resposta inválida ao listar execuções.', 500)
  }
  return {
    count: typeof data.count === 'number' ? data.count : data.items.length,
    items: data.items,
  }
}

const KNOWN_SSE_EVENTS = new Set<AiStreamEvent['type']>([
  'meta',
  'status',
  'tool_start',
  'tool_result',
  'text_delta',
  'evidence',
  'done',
  'error',
])

function parseSseBlock(rawBlock: string): AiStreamEvent | null {
  const lines = rawBlock.split(/\r?\n/)
  let eventName = 'message'
  const dataLines: string[] = []

  for (const line of lines) {
    if (!line || line.startsWith(':')) continue
    if (line.startsWith('event:')) {
      eventName = line.slice(6).trim()
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart())
    }
  }

  if (dataLines.length === 0 || !KNOWN_SSE_EVENTS.has(eventName as AiStreamEvent['type'])) {
    return null
  }
  const rawJson = dataLines.join('\n')
  try {
    const parsed = JSON.parse(rawJson) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    return { type: eventName, data: parsed } as AiStreamEvent
  } catch {
    return null
  }
}

export async function streamConversationMessage(
  conversationId: string,
  payload: SendConversationMessagePayload,
  onEvent: (event: AiStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  let response: Response
  try {
    response = await fetch(
      `${API_BASE_URL}/ai/conversations/${encodeURIComponent(conversationId)}/messages/stream`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify(payload),
        signal,
      },
    )
  } catch (error) {
    if (signal?.aborted) throw error
    throw new AiAgentApiError('Não foi possível conectar ao stream do Assistente IA.', 503)
  }

  if (!response.ok) {
    const parsed = await parseError(
      response,
      `Falha ao enviar mensagem ao Assistente IA (HTTP ${response.status}).`,
    )
    throw new AiAgentApiError(parsed.message, response.status, parsed.retryAfterSeconds)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!isSseContentType(contentType)) {
    throw new AiAgentApiError(
      'Resposta inesperada da API ao abrir stream (esperado text/event-stream).',
      response.status,
    )
  }
  if (!response.body) {
    throw new AiAgentApiError('Stream de resposta vazio recebido do servidor.', 502)
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let sawTerminal = false
  const emit = (event: AiStreamEvent) => {
    if (event.type === 'done' || event.type === 'error') sawTerminal = true
    onEvent(event)
  }

  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      for (;;) {
        const match = /\r?\n\r?\n/.exec(buffer)
        if (!match || match.index === undefined) break
        const block = buffer.slice(0, match.index)
        buffer = buffer.slice(match.index + match[0].length)
        const event = parseSseBlock(block)
        if (event) emit(event)
      }
    }
    buffer += decoder.decode()
    if (buffer.trim()) {
      const tailEvent = parseSseBlock(buffer)
      if (tailEvent) emit(tailEvent)
    }
    if (!sawTerminal && !signal?.aborted) {
      throw new AiAgentApiError(
        'O stream de resposta foi encerrado antes da conclusão pelo servidor.',
        502,
      )
    }
  } finally {
    reader.releaseLock()
  }
}
