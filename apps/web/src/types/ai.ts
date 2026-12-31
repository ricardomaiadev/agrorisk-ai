import type { BBox } from '@/types/municipality'

export type AiProviderKind = 'local_deterministic' | 'openai_compatible'

export type AiExecutionMode = 'deterministic' | 'llm' | 'llm_fallback'

export type AiFallbackReason =
  | 'timeout'
  | 'provider_unavailable'
  | 'invalid_output'
  | 'grounding_violation'

export type AiGuidedIntent =
  | 'explain_score'
  | 'largest_overlaps'
  | 'coverage_gaps'
  | 'data_lineage'
  | 'compare_changes'
  | 'custom'

export type AiCitationKind =
  | 'analysis'
  | 'factor'
  | 'layer'
  | 'evidence'
  | 'edition'
  | 'methodology'
  | 'comparison'

export interface AiCitation {
  id: string
  kind: AiCitationKind
  label: string
  excerpt: string
  layerId: string | null
  evidenceId: string | null
  bbox: BBox | null
}

export interface AiFinding {
  title: string
  explanation: string
  severity: 'info' | 'low' | 'medium' | 'high' | 'critical' | 'warning'
  citationIds: string[]
}

export interface AiProviderInfo {
  kind: AiProviderKind
  model: string
  mode: AiExecutionMode
  fallbackReason: AiFallbackReason | null
}

export interface AiGroundingSummary {
  grounded: boolean
  evidencePacketCount: number
  citedCount: number
  blockedCitationCount: number
  hasInsufficientEvidence: boolean
  disclaimer: string
}

export interface AiRateLimitInfo {
  maxRequestsPerMinute: number
  remaining: number
  resetInSeconds: number
}

export interface AiGuidedIntentMeta {
  intent: AiGuidedIntent
  label: string
  description: string
  requiresQuestion: boolean
  requiresCompareId: boolean
}

export interface AiStatusResponse {
  provider: AiProviderKind
  model: string
  configuredExternal: boolean
  timeoutMs: number
  rateLimit: AiRateLimitInfo
  guidedIntents: AiGuidedIntentMeta[]
}

export interface AiSynthesisRequest {
  analysisId: string
  allowFallback?: boolean
}

export interface AiSynthesisResponse {
  analysisId: string
  generatedAt: string
  methodologyVersion: string
  provider: AiProviderInfo
  grounding: AiGroundingSummary
  executiveSummary: string
  findings: AiFinding[]
  coverageAndLimitations: string[]
  recommendedActions: string[]
  citations: AiCitation[]
}

export interface AiQueryRequest {
  analysisId: string
  intent: AiGuidedIntent
  question?: string
  compareWithAnalysisId?: string
  allowFallback?: boolean
}

export interface AiQueryResponse {
  analysisId: string
  compareWithAnalysisId: string | null
  intent: AiGuidedIntent
  question: string | null
  generatedAt: string
  provider: AiProviderInfo
  grounding: AiGroundingSummary
  answeredWithEvidence: boolean
  outOfScopeNotice: string | null
  answer: string
  keyPoints: AiFinding[]
  coverageAndLimitations: string[]
  citations: AiCitation[]
}
