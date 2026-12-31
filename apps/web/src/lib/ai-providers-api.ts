import type {
  AiDiscoveredModelsResponse,
  AiProviderCatalogItem,
  AiProviderConfigView,
  AiProviderTestResponse,
  AiProvidersListResponse,
  CreateAiProviderPayload,
  UpdateAiProviderPayload,
} from '@/types/ai-provider'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api').replace(/\/+$/, '')

export class AiProvidersApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'AiProvidersApiError'
    this.status = status
  }
}

function isJsonContentType(contentType: string): boolean {
  return contentType.toLowerCase().includes('application/json')
}

async function parseErrorMessage(response: Response, fallback: string): Promise<string> {
  if (response.status === 403) {
    return 'A configuração de provedores de IA está restrita ao ambiente local (localhost).'
  }
  let message =
    response.status === 503
      ? 'Serviço de configuração de IA temporariamente indisponível.'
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
  return message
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
    throw new AiProvidersApiError('Não foi possível conectar à API de provedores de IA.', 503)
  }

  if (!response.ok) {
    throw new AiProvidersApiError(await parseErrorMessage(response, fallbackError), response.status)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!isJsonContentType(contentType)) {
    throw new AiProvidersApiError('Resposta inesperada da API (esperado JSON).', response.status)
  }
  return (await response.json()) as T
}

export async function fetchAiProviderCatalog(
  signal?: AbortSignal,
): Promise<AiProviderCatalogItem[]> {
  const data = await requestJson<AiProviderCatalogItem[] | { items?: AiProviderCatalogItem[] }>(
    '/ai/providers/catalog',
    { method: 'GET', signal },
    'Falha ao carregar catálogo de provedores de IA.',
  )
  if (Array.isArray(data)) return data
  if (data && Array.isArray(data.items)) return data.items
  throw new AiProvidersApiError('Catálogo de provedores inválido.', 500)
}

export async function fetchAiProviders(
  signal?: AbortSignal,
): Promise<AiProvidersListResponse> {
  const data = await requestJson<Partial<AiProvidersListResponse>>(
    '/ai/providers',
    { method: 'GET', signal },
    'Falha ao carregar provedores configurados.',
  )
  if (!data || !Array.isArray(data.items) || !data.activeMode) {
    throw new AiProvidersApiError('Resposta de provedores inválida.', 500)
  }
  return data as AiProvidersListResponse
}

export async function createAiProvider(
  payload: CreateAiProviderPayload,
  signal?: AbortSignal,
): Promise<AiProviderConfigView> {
  return requestJson<AiProviderConfigView>(
    '/ai/providers',
    { method: 'POST', body: JSON.stringify(payload), signal },
    'Falha ao cadastrar provedor de IA.',
  )
}

export async function updateAiProvider(
  id: string,
  payload: UpdateAiProviderPayload,
  signal?: AbortSignal,
): Promise<AiProviderConfigView> {
  return requestJson<AiProviderConfigView>(
    `/ai/providers/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(payload), signal },
    'Falha ao atualizar provedor de IA.',
  )
}

export async function deleteAiProvider(id: string, signal?: AbortSignal): Promise<void> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/ai/providers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new AiProvidersApiError('Não foi possível conectar à API para remover o provedor.', 503)
  }
  if (!response.ok && response.status !== 204) {
    throw new AiProvidersApiError(
      await parseErrorMessage(response, 'Falha ao remover provedor de IA.'),
      response.status,
    )
  }
}

export async function activateAiProvider(
  id: string,
  signal?: AbortSignal,
): Promise<AiProviderConfigView> {
  return requestJson<AiProviderConfigView>(
    `/ai/providers/${encodeURIComponent(id)}/activate`,
    { method: 'POST', signal },
    'Falha ao ativar provedor de IA.',
  )
}

export async function deactivateAiProviders(
  signal?: AbortSignal,
): Promise<AiProvidersListResponse> {
  return requestJson<AiProvidersListResponse>(
    '/ai/providers/deactivate',
    { method: 'POST', signal },
    'Falha ao alternar para modo determinístico.',
  )
}

export async function discoverAiProviderModels(
  id: string,
  signal?: AbortSignal,
): Promise<AiDiscoveredModelsResponse> {
  return requestJson<AiDiscoveredModelsResponse>(
    `/ai/providers/${encodeURIComponent(id)}/models`,
    { method: 'POST', signal },
    'Falha ao consultar modelos disponíveis.',
  )
}

export async function testAiProviderConnection(
  id: string,
  signal?: AbortSignal,
): Promise<AiProviderTestResponse> {
  return requestJson<AiProviderTestResponse>(
    `/ai/providers/${encodeURIComponent(id)}/test`,
    { method: 'POST', signal },
    'Falha ao testar conexão com o provedor de IA.',
  )
}
