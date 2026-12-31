export type AiProviderType =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'groq'
  | 'openrouter'
  | 'ollama'
  | 'openai_compatible'

export type AiVerificationStatus = 'mock_tested' | 'real_homologated'

export type AiTestStatus = 'never' | 'passed' | 'failed'

export type AiModelLifecycle = 'recommended' | 'stable' | 'preview' | 'legacy'

export interface AiSuggestedModel {
  id: string
  label: string
  supportsToolCallingHint: boolean | null
  lifecycle: AiModelLifecycle
}

export interface AiProviderCatalogItem {
  kind: AiProviderType
  label: string
  description: string
  defaultBaseUrl: string | null
  requiresApiKey: boolean
  requiresCustomBaseUrl: boolean
  supportsLiveModelList: boolean
  verificationStatus: AiVerificationStatus
  suggestedModels: AiSuggestedModel[]
}

export interface AiProviderConfigView {
  id: string
  name: string
  providerKind: AiProviderType
  modelId: string
  baseUrl: string | null
  hasApiKey: boolean
  apiKeyPreview: string | null
  timeoutMs: number
  maxOutputTokens: number
  isActive: boolean
  supportsToolCalling: boolean | null
  lastTestedAt: string | null
  lastTestStatus: AiTestStatus
  lastTestError: string | null
  lastResolvedModelId: string | null
  createdAt: string
  updatedAt: string
}

export interface AiProvidersListResponse {
  activeMode: 'llm' | 'deterministic_no_llm'
  activeProviderId: string | null
  encryptionMode: 'env_key' | 'local_keyfile'
  items: AiProviderConfigView[]
}

export interface CreateAiProviderPayload {
  name: string
  providerKind: AiProviderType
  modelId: string
  baseUrl?: string | null
  apiKey?: string | null
  timeoutMs?: number
  maxOutputTokens?: number
  isActive?: boolean
}

export interface UpdateAiProviderPayload {
  name?: string
  providerKind?: AiProviderType
  modelId?: string
  baseUrl?: string | null
  apiKey?: string
  clearApiKey?: boolean
  timeoutMs?: number
  maxOutputTokens?: number
}

export interface AiDiscoveredModelsResponse {
  source: 'live_api' | 'catalog_fallback'
  models: AiSuggestedModel[]
  warning: string | null
  billingNotice: string
}

export interface AiTokenUsage {
  inputTokens: number | null
  outputTokens: number | null
  totalTokens: number | null
}

export interface AiProviderTestResponse {
  ok: boolean
  latencyMs: number
  supportsToolCalling: boolean
  modelResponded: boolean
  requestedModelId: string
  resolvedModelId: string | null
  usage: AiTokenUsage | null
  error: string | null
  provider: AiProviderConfigView
}
