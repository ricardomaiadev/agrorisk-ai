import type {
  AiModelLifecycle,
  AiProviderCatalogItem,
  AiProviderType,
  AiSuggestedModel,
} from './ai.types.js';

export const AI_PROVIDER_TYPES = [
  'gemini',
  'openai',
  'anthropic',
  'groq',
  'openrouter',
  'ollama',
  'openai_compatible',
] as const satisfies readonly AiProviderType[];

export const MODEL_DISCOVERY_BILLING_NOTICE =
  'Modelos listados pela API não garantem acesso gratuito ou cota ativa; verifique limites e faturamento no provedor.';

export function classifyModelLifecycle(
  _providerKind: AiProviderType,
  modelId: string,
): AiModelLifecycle {
  const id = modelId.toLowerCase();
  if (/preview|experimental|-exp(?:[-:/]|$)/u.test(id)) return 'preview';
  if (
    /(?:^|\/)(?:gemini-(?:2\.5|2\.0|1\.5)-|gpt-3\.5|gpt-4-turbo|claude-3[-.]5-(?:haiku|sonnet)|llama-3\.1-|llama3\.2)/u.test(
      id,
    )
  )
    return 'legacy';
  return 'stable';
}

export function suggestedModel(
  kind: AiProviderType,
  id: string,
  recommendedId?: string,
): AiSuggestedModel {
  return {
    id,
    label: id,
    supportsToolCallingHint: null,
    lifecycle:
      id === recommendedId ? 'recommended' : classifyModelLifecycle(kind, id),
  };
}

function entry(
  kind: AiProviderType,
  label: string,
  description: string,
  defaultBaseUrl: string | null,
  modelIds: string[],
  options?: {
    verificationStatus?: 'mock_tested' | 'real_homologated';
    recommendedModelId?: string;
  },
): AiProviderCatalogItem {
  return {
    kind,
    label,
    description,
    defaultBaseUrl,
    requiresApiKey: kind !== 'ollama' && kind !== 'openai_compatible',
    requiresCustomBaseUrl: defaultBaseUrl === null,
    supportsLiveModelList: true,
    verificationStatus: options?.verificationStatus ?? 'mock_tested',
    suggestedModels: modelIds.map((id) =>
      suggestedModel(kind, id, options?.recommendedModelId),
    ),
  };
}

export const AI_PROVIDERS_CATALOG: Record<
  AiProviderType,
  AiProviderCatalogItem
> = {
  gemini: entry(
    'gemini',
    'Google Gemini',
    'API Gemini do Google.',
    'https://generativelanguage.googleapis.com/v1beta',
    [
      'gemini-3.5-flash',
      'gemini-3.5-flash-lite',
      'gemini-3-flash-preview',
      'gemini-3.1-pro-preview',
      'gemini-2.5-flash',
      'gemini-2.5-pro',
    ],
    {
      verificationStatus: 'real_homologated',
      recommendedModelId: 'gemini-3.5-flash',
    },
  ),
  openai: entry(
    'openai',
    'OpenAI',
    'API de modelos GPT.',
    'https://api.openai.com/v1',
    ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini'],
  ),
  anthropic: entry(
    'anthropic',
    'Anthropic',
    'API de modelos Claude.',
    'https://api.anthropic.com/v1',
    ['claude-sonnet-4-20250514', 'claude-3-5-haiku-20241022'],
  ),
  groq: entry(
    'groq',
    'Groq',
    'API de inferência da Groq.',
    'https://api.groq.com/openai/v1',
    ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
  ),
  openrouter: entry(
    'openrouter',
    'OpenRouter',
    'API de modelos de diversos provedores.',
    'https://openrouter.ai/api/v1',
    [
      'google/gemini-2.5-flash',
      'openai/gpt-4.1-mini',
      'anthropic/claude-3.5-sonnet',
    ],
  ),
  ollama: entry(
    'ollama',
    'Ollama',
    'API para modelos servidos pelo Ollama.',
    'http://127.0.0.1:11434/v1',
    ['llama3.2', 'qwen2.5:7b', 'mistral'],
  ),
  openai_compatible: entry(
    'openai_compatible',
    'OpenAI-compatible',
    'Endpoint personalizável com API compatível com OpenAI.',
    null,
    [],
  ),
};

export function allowsProviderLoopback(kind: AiProviderType): boolean {
  return kind === 'ollama' || kind === 'openai_compatible';
}
