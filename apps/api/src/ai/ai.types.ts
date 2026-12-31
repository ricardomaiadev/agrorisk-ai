import type { RiskComparisonResponse } from '../reports/reports.compare.js';
import type { RiskAnalysisRecord } from '../reports/reports.service.js';

export type AiProviderKind = 'local_deterministic' | 'openai_compatible';
export type AiExecutionMode = 'deterministic' | 'llm' | 'llm_fallback';
export type AiFallbackReason =
  'timeout' | 'provider_unavailable' | 'invalid_output' | 'grounding_violation';

export interface AiProviderInfo {
  kind: AiProviderKind;
  model: string;
  mode: AiExecutionMode;
  fallbackReason: AiFallbackReason | null;
}

export type AiGuidedIntent =
  | 'explain_score'
  | 'largest_overlaps'
  | 'coverage_gaps'
  | 'data_lineage'
  | 'compare_changes'
  | 'custom';

export interface AiGuidedIntentMeta {
  intent: AiGuidedIntent;
  label: string;
  description: string;
  requiresQuestion: boolean;
  requiresCompareId: boolean;
}

export interface AiSynthesisRequest {
  analysisId: string;
  allowFallback: boolean;
}

export interface AiQueryRequest extends AiSynthesisRequest {
  intent: AiGuidedIntent;
  question?: string;
  compareWithAnalysisId?: string;
}

export interface AiCitation {
  id: string;
  kind:
    | 'analysis'
    | 'methodology'
    | 'factor'
    | 'layer'
    | 'evidence'
    | 'edition'
    | 'comparison';
  label: string;
  excerpt: string;
  layerId: string | null;
  evidenceId: string | null;
  bbox: RiskAnalysisRecord['target']['bbox'] | null;
}

export interface AiEvidencePacket {
  analysis: RiskAnalysisRecord;
  comparison?: RiskComparisonResponse;
  citations: AiCitation[];
  citationMap: Map<string, AiCitation>;
  hasInsufficientEvidence: boolean;
  coverageAndLimitations: string[];
}

export interface AiFinding {
  title: string;
  explanation: string;
  severity: 'info' | 'low' | 'medium' | 'high' | 'critical' | 'warning';
  citationIds: string[];
}

export interface AiSynthesisOutput {
  executiveSummary: string;
  findings: AiFinding[];
  coverageAndLimitations: string[];
  recommendedActions: string[];
}

export interface AiQueryOutput {
  answeredWithEvidence: boolean;
  outOfScopeNotice: string | null;
  answer: string;
  keyPoints: AiFinding[];
  coverageAndLimitations: string[];
}

export interface AiGroundingSummary {
  grounded: boolean;
  evidencePacketCount: number;
  citedCount: number;
  blockedCitationCount: number;
  hasInsufficientEvidence: boolean;
  disclaimer: string;
}

interface AiResponse {
  analysisId: string;
  generatedAt: string;
  provider: AiProviderInfo;
  grounding: AiGroundingSummary;
  citations: AiCitation[];
}

export interface AiSynthesisResponse extends AiResponse, AiSynthesisOutput {
  methodologyVersion: string;
}

export interface AiQueryResponse extends AiResponse, AiQueryOutput {
  intent: AiGuidedIntent;
  question: string | null;
  compareWithAnalysisId: string | null;
}

export interface AiStatusResponse {
  provider: AiProviderKind;
  model: string;
  configuredExternal: boolean;
  timeoutMs: number;
  rateLimit: {
    maxRequestsPerMinute: number;
    remaining: number;
    resetInSeconds: number;
  };
  guidedIntents: AiGuidedIntentMeta[];
}

export type AiProviderType =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'groq'
  | 'openrouter'
  | 'ollama'
  | 'openai_compatible';

export type AiEncryptionMode = 'env_key' | 'local_keyfile';
export type AiTestStatus = 'never' | 'passed' | 'failed';

export type AiModelLifecycle = 'recommended' | 'stable' | 'preview' | 'legacy';

export interface AiSuggestedModel {
  lifecycle: AiModelLifecycle;
  id: string;
  label: string;
  supportsToolCallingHint: boolean | null;
}

export interface AiProviderCatalogItem {
  kind: AiProviderType;
  label: string;
  description: string;
  defaultBaseUrl: string | null;
  requiresApiKey: boolean;
  requiresCustomBaseUrl: boolean;
  supportsLiveModelList: boolean;
  verificationStatus: 'mock_tested' | 'real_homologated';
  suggestedModels: AiSuggestedModel[];
}

export interface AiProviderConfigView {
  id: string;
  name: string;
  providerKind: AiProviderType;
  modelId: string;
  baseUrl: string | null;
  hasApiKey: boolean;
  apiKeyPreview: string | null;
  timeoutMs: number;
  maxOutputTokens: number;
  isActive: boolean;
  supportsToolCalling: boolean | null;
  lastTestedAt: string | null;
  lastTestStatus: AiTestStatus;
  lastTestError: string | null;
  lastResolvedModelId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AiProvidersListResponse {
  activeMode: 'llm' | 'deterministic_no_llm';
  activeProviderId: string | null;
  encryptionMode: AiEncryptionMode;
  items: AiProviderConfigView[];
}

export interface AiDiscoveredModelsResponse {
  billingNotice: string;
  source: 'live_api' | 'catalog_fallback';
  models: AiSuggestedModel[];
  warning: string | null;
}

export interface AiTokenUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}

export interface AiProviderTestResponse {
  requestedModelId: string;
  resolvedModelId: string | null;
  ok: boolean;
  latencyMs: number;
  supportsToolCalling: boolean;
  modelResponded: boolean;
  usage: AiTokenUsage | null;
  error: string | null;
  provider: AiProviderConfigView;
}
