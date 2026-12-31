import type { AiCitation } from '@/types/ai'
import type { AiTokenUsage } from '@/types/ai-provider'

export type AiConversationMode = 'llm' | 'deterministic_no_llm'

export type AiStreamPhase =
  | 'preparing'
  | 'thinking'
  | 'running_tools'
  | 'responding'
  | 'finalizing'

export type AiToolStatus = 'ok' | 'error' | 'blocked'

export interface AiToolExecutionRecord {
  toolCallId: string
  toolName: string
  inputSummary: string
  status: AiToolStatus | 'running'
  durationMs: number | null
  summary: string | null
  persistedAnalysisId: string | null
  requiresPersistenceConfirmation: boolean
}

export interface AiConversationSummary {
  id: string
  title: string
  activeAreaId: string | null
  activeAnalysisId: string | null
  messageCount: number
  createdAt: string
  updatedAt: string
}

export interface AiConversationsListResponse {
  count: number
  items: AiConversationSummary[]
}

export interface AiMessageMetadata {
  runId?: string | null
  mode?: AiConversationMode
  providerKind?: string | null
  providerName?: string | null
  requestedModelId?: string | null
  resolvedModelId?: string | null
  latencyMs?: number | null
  ttftMs?: number | null
  usage?: AiTokenUsage | null
  toolCalls?: AiToolExecutionRecord[]
  citations?: AiCitation[]
  coverageAndLimitations?: string[]
  hasInsufficientEvidence?: boolean
  disclaimer?: string | null
  persistedAnalysisId?: string | null
  requiresPersistenceConfirmation?: boolean
  activeAreaId?: string | null
  activeAnalysisId?: string | null
}

export interface AiMessageRecord {
  id: string
  conversationId: string
  role: 'user' | 'assistant' | 'system'
  content: string
  metadata: AiMessageMetadata
  createdAt: string
}

export interface AiConversationDetail extends AiConversationSummary {
  messages: AiMessageRecord[]
}

export interface CreateAiConversationPayload {
  title?: string
  activeAreaId?: string | null
  activeAnalysisId?: string | null
}

export interface SendConversationMessagePayload {
  content: string
  mode?: AiConversationMode
  activeAreaId?: string | null
  activeAnalysisId?: string | null
  allowPersistSnapshot?: boolean
}

export interface AiRunItem {
  id: string
  conversationId: string | null
  providerConfigId: string | null
  operation: string
  providerKind: string
  requestedModelId: string
  resolvedModelId: string | null
  mode: string
  status: 'succeeded' | 'failed' | 'timeout' | 'rate_limited'
  latencyMs: number
  ttftMs: number | null
  usage: AiTokenUsage | null
  toolCalls: Array<{ toolName: string; status?: string; durationMs?: number | null }>
  errorCode: string | null
  errorMessage: string | null
  createdAt: string
}

export interface AiRunsListResponse {
  count: number
  items: AiRunItem[]
}

export interface AiStreamMetaEvent {
  runId: string
  conversationId: string
  userMessageId: string
  mode: AiConversationMode
  providerKind: string
  providerName: string | null
  requestedModelId: string
  activeAreaId: string | null
  activeAnalysisId: string | null
}

export interface AiStreamStatusEvent {
  phase: AiStreamPhase
  message: string
}

export interface AiStreamToolStartEvent {
  toolCallId: string
  toolName: string
  inputSummary: string
}

export interface AiStreamToolResultEvent {
  toolCallId: string
  toolName: string
  status: AiToolStatus
  durationMs: number | null
  summary: string | null
  persistedAnalysisId: string | null
  requiresPersistenceConfirmation: boolean
}

export interface AiStreamTextDeltaEvent {
  delta: string
}

export interface AiStreamEvidenceEvent {
  citations: AiCitation[]
  coverageAndLimitations: string[]
  hasInsufficientEvidence: boolean
  activeAnalysisId: string | null
}

export interface AiStreamDoneEvent {
  runId: string
  assistantMessageId: string
  mode: AiConversationMode
  providerKind: string
  requestedModelId: string
  resolvedModelId: string | null
  latencyMs: number
  ttftMs: number | null
  usage: AiTokenUsage | null
  toolCalls: AiToolExecutionRecord[]
  citations: AiCitation[]
  coverageAndLimitations: string[]
  hasInsufficientEvidence: boolean
  disclaimer: string
  persistedAnalysisId: string | null
  requiresPersistenceConfirmation: boolean
  activeAnalysisId?: string | null
}

export interface AiStreamErrorEvent {
  runId: string | null
  code: string
  message: string
  retryAfterSeconds: number | null
}

export type AiStreamEvent =
  | { type: 'meta'; data: AiStreamMetaEvent }
  | { type: 'status'; data: AiStreamStatusEvent }
  | { type: 'tool_start'; data: AiStreamToolStartEvent }
  | { type: 'tool_result'; data: AiStreamToolResultEvent }
  | { type: 'text_delta'; data: AiStreamTextDeltaEvent }
  | { type: 'evidence'; data: AiStreamEvidenceEvent }
  | { type: 'done'; data: AiStreamDoneEvent }
  | { type: 'error'; data: AiStreamErrorEvent }
