import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  GitCompareArrows,
  Loader2,
  MapPin,
  MessageSquarePlus,
  RefreshCw,
  Save,
  Send,
  Settings2,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Wrench,
  X,
  XCircle,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  createAiConversation,
  deleteAiConversation,
  getAiConversation,
  listAiConversations,
  listAiRuns,
  streamConversationMessage,
} from '@/lib/ai-agent-api'
import type {
  AiCitation,
  AiExecutionMode,
  AiFinding,
  AiGuidedIntent,
  AiQueryRequest,
  AiQueryResponse,
  AiSynthesisResponse,
} from '@/types/ai'
import type {
  AiConversationMode,
  AiConversationSummary,
  AiMessageRecord,
  AiRunItem,
  AiStreamEvent,
  AiToolExecutionRecord,
} from '@/types/ai-agent'
import type { AiProviderConfigView } from '@/types/ai-provider'
import type { AreaFeature } from '@/types/area'
import type { RiskAnalysisRecord, RiskAnalysisSummaryItem } from '@/types/report'

const MODE_BADGE: Record<AiExecutionMode, { label: string; className: string }> = {
  deterministic: {
    label: 'Modo determinístico (sem LLM)',
    className: 'border-amber-300 bg-amber-50 text-amber-950',
  },
  llm: {
    label: 'LLM ativa',
    className: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  },
  llm_fallback: {
    label: 'Fallback determinístico (sem LLM)',
    className: 'border-orange-300 bg-orange-50 text-orange-950',
  },
}

const FINDING_TONE: Record<AiFinding['severity'], string> = {
  info: 'border-border bg-muted/20',
  low: 'border-lime-200 bg-lime-50/40',
  medium: 'border-amber-200 bg-amber-50/40',
  high: 'border-orange-200 bg-orange-50/40',
  critical: 'border-red-200 bg-red-50/40',
  warning: 'border-amber-300 bg-amber-50/70',
}

const QUICK_INTENTS: Array<{
  intent: Exclude<AiGuidedIntent, 'compare_changes' | 'custom'>
  label: string
}> = [
  { intent: 'explain_score', label: 'Explicar pontuação' },
  { intent: 'largest_overlaps', label: 'Maiores sobreposições' },
  { intent: 'coverage_gaps', label: 'Lacunas de cobertura' },
  { intent: 'data_lineage', label: 'Fontes e edições' },
]

const STARTER_PROMPTS = [
  'Liste as áreas cadastradas e resuma o status de cobertura territorial de cada uma.',
  'Execute uma nova análise de risco para a área ativa e explique os principais fatores sem salvar no histórico.',
  'Quais são as lacunas de cobertura e limitações das camadas socioambientais oficiais?',
  'Mostre a linhagem e a qualidade atual das bases no PostGIS.',
]

type DialogTab = 'chat' | 'guided'

type StreamingDraft = {
  content: string
  statusMessage: string
  mode: AiConversationMode | null
  providerKind: string | null
  requestedModelId: string | null
  toolCalls: AiToolExecutionRecord[]
  citations: AiCitation[]
  coverageAndLimitations: string[]
  hasInsufficientEvidence: boolean
  persistedAnalysisId: string | null
  requiresPersistenceConfirmation: boolean
}

function createEmptyDraft(): StreamingDraft {
  return {
    content: '',
    statusMessage: 'Preparando execução...',
    mode: null,
    providerKind: null,
    requestedModelId: null,
    toolCalls: [],
    citations: [],
    coverageAndLimitations: [],
    hasInsufficientEvidence: false,
    persistedAnalysisId: null,
    requiresPersistenceConfirmation: false,
  }
}

function formatRunDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function CitationPills({
  citations,
  onFocusCitation,
}: {
  citations: AiCitation[]
  onFocusCitation: (citation: AiCitation) => void
}) {
  if (citations.length === 0) return null

  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {citations.map((citation) => {
        const canFocus = Boolean(citation.evidenceId || citation.bbox)
        if (canFocus) {
          return (
            <button
              key={citation.id}
              type="button"
              onClick={() => onFocusCitation(citation)}
              title={`${citation.label}: ${citation.excerpt}`}
              className="inline-flex max-w-full items-center gap-1 rounded border border-primary/35 bg-primary/5 px-1.5 py-0.5 text-[10px] font-medium text-primary transition-colors hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <MapPin className="size-2.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{citation.label}</span>
            </button>
          )
        }
        return (
          <span
            key={citation.id}
            title={`${citation.label}: ${citation.excerpt}`}
            className="inline-flex max-w-full items-center rounded border border-border bg-muted/50 px-1.5 py-0.5 text-[10px] text-muted-foreground"
          >
            <span className="truncate">{citation.label}</span>
          </span>
        )
      })}
    </div>
  )
}

function CitationIdPills({
  citationIds,
  citationMap,
  onFocusCitation,
}: {
  citationIds: string[]
  citationMap: Map<string, AiCitation>
  onFocusCitation: (citation: AiCitation) => void
}) {
  const resolved = citationIds
    .map((id) => citationMap.get(id))
    .filter((item): item is AiCitation => Boolean(item))
  return <CitationPills citations={resolved} onFocusCitation={onFocusCitation} />
}

function ToolTimeline({ toolCalls }: { toolCalls: AiToolExecutionRecord[] }) {
  if (toolCalls.length === 0) return null
  return (
    <ul className="space-y-1 rounded-md border border-border bg-background/80 p-2 text-[10px]">
      {toolCalls.map((call) => (
        <li key={call.toolCallId} className="flex flex-wrap items-center gap-1.5">
          {call.status === 'running' ? (
            <Loader2 className="size-3 shrink-0 animate-spin text-primary" aria-hidden="true" />
          ) : call.status === 'ok' ? (
            <CheckCircle2 className="size-3 shrink-0 text-emerald-700" aria-hidden="true" />
          ) : call.status === 'blocked' ? (
            <AlertTriangle className="size-3 shrink-0 text-amber-700" aria-hidden="true" />
          ) : (
            <XCircle className="size-3 shrink-0 text-red-700" aria-hidden="true" />
          )}
          <Wrench className="size-2.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="font-mono font-semibold text-foreground">{call.toolName}</span>
          {call.durationMs !== null && (
            <span className="rounded bg-muted px-1 py-0 text-[9px] tabular-nums text-muted-foreground">
              {call.durationMs} ms
            </span>
          )}
          {call.status === 'blocked' && (
            <span className="rounded border border-amber-300 bg-amber-50 px-1 py-0 text-[9px] font-medium text-amber-950">
              Confirmação necessária
            </span>
          )}
          {call.summary && (
            <span className="truncate text-muted-foreground" title={call.summary}>
              — {call.summary}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

type RiskAiDialogProps = {
  open: boolean
  analysis: RiskAnalysisRecord | null
  savedAreas: AreaFeature[]
  otherSnapshots: RiskAnalysisSummaryItem[]
  activeMode: AiConversationMode
  activeProvider: AiProviderConfigView | null
  synthesis: AiSynthesisResponse | null
  synthesisLoading: boolean
  synthesisError: string | null
  queryResult: AiQueryResponse | null
  queryLoading: boolean
  queryError: string | null
  onClose: () => void
  onOpenSettings: () => void
  onRefreshSynthesis: () => void
  onRunQuery: (payload: Omit<AiQueryRequest, 'analysisId'>) => void
  onFocusCitation: (citation: AiCitation) => void
  onPersistedAnalysisCreated: (analysisId: string) => void
}

export function RiskAiDialog(props: RiskAiDialogProps) {
  if (!props.open) return null
  return <RiskAiDialogContent key={props.analysis?.id ?? 'general'} {...props} />
}

function RiskAiDialogContent({
  open,
  analysis,
  savedAreas,
  otherSnapshots,
  activeMode: _activeMode,
  activeProvider,
  synthesis,
  synthesisLoading,
  synthesisError,
  queryResult,
  queryLoading,
  queryError,
  onClose,
  onOpenSettings,
  onRefreshSynthesis,
  onRunQuery,
  onFocusCitation,
  onPersistedAnalysisCreated,
}: RiskAiDialogProps) {
  const [activeTab, setActiveTab] = useState<DialogTab>('chat')
  const [question, setQuestion] = useState('')
  const [compareId, setCompareId] = useState('')

  // Conversational agent state
  const [conversations, setConversations] = useState<AiConversationSummary[]>([])
  const [selectedConversationId, setSelectedConversationId] = useState<string>('')
  const [messages, setMessages] = useState<AiMessageRecord[]>([])
  const [conversationsLoading, setConversationsLoading] = useState(true)
  const [conversationError, setConversationError] = useState<string | null>(null)
  const [confirmDeleteConv, setConfirmDeleteConv] = useState(false)

  const [contextAreaId, setContextAreaId] = useState(analysis?.target.areaId ?? '')
  const [contextAnalysisId, setContextAnalysisId] = useState(analysis?.id ?? '')
  const [modeOverride, setModeOverride] = useState<AiConversationMode | null>(null)
  const selectedMode = modeOverride ?? 'llm'
  const [chatInput, setChatInput] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [streamingDraft, setStreamingDraft] = useState<StreamingDraft | null>(null)
  const [pendingPersistencePrompt, setPendingPersistencePrompt] = useState<string | null>(null)

  const [showRuns, setShowRuns] = useState(false)
  const [runs, setRuns] = useState<AiRunItem[]>([])
  const [runsLoading, setRunsLoading] = useState(false)

  const dialogRef = useRef<HTMLDivElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const streamAbortRef = useRef<AbortController | null>(null)
  const chatEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    let active = true

    void listAiConversations(20, controller.signal)
      .then(async (res) => {
        if (!active || controller.signal.aborted) return
        setConversations(res.items)
        if (res.items.length > 0) {
          const target = res.items[0]!
          setSelectedConversationId(target.id)
          const detail = await getAiConversation(target.id, controller.signal)
          if (!active || controller.signal.aborted) return
          setMessages(detail.messages)
        } else {
          setSelectedConversationId('')
          setMessages([])
        }
        setConversationError(null)
      })
      .catch((error) => {
        if (!active || controller.signal.aborted) return
        setConversationError(
          error instanceof Error ? error.message : 'Falha ao carregar conversas de IA.',
        )
      })
      .finally(() => {
        if (active && !controller.signal.aborted) setConversationsLoading(false)
      })

    return () => {
      active = false
      controller.abort()
      streamAbortRef.current?.abort()
      streamAbortRef.current = null
    }
  }, [open, analysis?.id])

  useEffect(() => {
    if (!open) return
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    requestAnimationFrame(() => closeButtonRef.current?.focus())
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const active = document.activeElement
      if (!(active instanceof HTMLElement) || !dialogRef.current.contains(active)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
      } else if (event.shiftKey && active === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      previousFocusRef.current?.focus()
    }
  }, [open, onClose])

  useEffect(() => {
    if (activeTab === 'chat' && open) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
    }
  }, [messages.length, streamingDraft?.content, streamingDraft?.toolCalls.length, activeTab, open])

  const loadRuns = useCallback((conversationId?: string) => {
    setRunsLoading(true)
    void listAiRuns({ limit: 15, conversationId: conversationId || undefined })
      .then((res) => setRuns(res.items))
      .catch(() => setRuns([]))
      .finally(() => setRunsLoading(false))
  }, [])

  const handleSelectConversation = useCallback((id: string) => {
    if (isStreaming) return
    setConfirmDeleteConv(false)
    setPendingPersistencePrompt(null)
    setSelectedConversationId(id)
    setConversationError(null)
    if (!id) {
      setMessages([])
      return
    }
    setConversationsLoading(true)
    void getAiConversation(id)
      .then((detail) => {
        setMessages(detail.messages)
        if (detail.activeAreaId) setContextAreaId(detail.activeAreaId)
        if (detail.activeAnalysisId) setContextAnalysisId(detail.activeAnalysisId)
      })
      .catch((error) => {
        setConversationError(
          error instanceof Error ? error.message : 'Falha ao carregar histórico da conversa.',
        )
      })
      .finally(() => setConversationsLoading(false))
  }, [isStreaming])

  const handleNewConversation = useCallback(async () => {
    if (isStreaming) return
    setConfirmDeleteConv(false)
    setPendingPersistencePrompt(null)
    setConversationError(null)
    setConversationsLoading(true)
    try {
      const created = await createAiConversation({
        title: analysis ? `Análise #${analysis.id.slice(0, 8)}` : 'Nova conversa',
        activeAreaId: contextAreaId || null,
        activeAnalysisId: contextAnalysisId || null,
      })
      setConversations((current) => [created, ...current])
      setSelectedConversationId(created.id)
      setMessages([])
    } catch (error) {
      setConversationError(
        error instanceof Error ? error.message : 'Falha ao criar nova conversa.',
      )
    } finally {
      setConversationsLoading(false)
    }
  }, [analysis, contextAnalysisId, contextAreaId, isStreaming])

  const handleDeleteCurrentConversation = useCallback(async () => {
    if (!selectedConversationId || isStreaming) return
    setConversationError(null)
    setConfirmDeleteConv(false)
    try {
      await deleteAiConversation(selectedConversationId)
      const remaining = conversations.filter((item) => item.id !== selectedConversationId)
      setConversations(remaining)
      if (remaining[0]) {
        handleSelectConversation(remaining[0].id)
      } else {
        setSelectedConversationId('')
        setMessages([])
      }
    } catch (error) {
      setConversationError(
        error instanceof Error ? error.message : 'Falha ao excluir conversa.',
      )
    }
  }, [conversations, handleSelectConversation, isStreaming, selectedConversationId])

  const sendMessage = useCallback(
    async (rawText: string, allowPersistSnapshot = false) => {
      const content = rawText.trim()
      if (!content || isStreaming) return

      setConversationError(null)
      setPendingPersistencePrompt(null)

      if (selectedMode === 'deterministic_no_llm' && !contextAnalysisId) {
        setConversationError(
          'O modo determinístico (sem LLM) exige uma análise selecionada no campo de contexto.',
        )
        return
      }

      let targetConvId = selectedConversationId
      if (!targetConvId) {
        try {
          const created = await createAiConversation({
            title: content.slice(0, 60),
            activeAreaId: contextAreaId || null,
            activeAnalysisId: contextAnalysisId || null,
          })
          setConversations((current) => [created, ...current])
          setSelectedConversationId(created.id)
          targetConvId = created.id
        } catch (error) {
          setConversationError(
            error instanceof Error ? error.message : 'Falha ao criar conversa.',
          )
          return
        }
      }

      const optimisticUserMessage: AiMessageRecord = {
        id: `local-user-${Date.now()}`,
        conversationId: targetConvId,
        role: 'user',
        content,
        metadata: {},
        createdAt: new Date().toISOString(),
      }
      setMessages((current) => [...current, optimisticUserMessage])
      setChatInput('')
      setIsStreaming(true)
      setStreamingDraft(createEmptyDraft())

      const controller = new AbortController()
      streamAbortRef.current = controller

      const applyEvent = (event: AiStreamEvent) => {
        if (event.type === 'meta') {
          setStreamingDraft((current) =>
            current
              ? {
                  ...current,
                  mode: event.data.mode,
                  providerKind: event.data.providerKind,
                  requestedModelId: event.data.requestedModelId,
                }
              : current,
          )
        } else if (event.type === 'status') {
          setStreamingDraft((current) =>
            current ? { ...current, statusMessage: event.data.message } : current,
          )
        } else if (event.type === 'tool_start') {
          setStreamingDraft((current) => {
            if (!current) return current
            const nextCall: AiToolExecutionRecord = {
              toolCallId: event.data.toolCallId,
              toolName: event.data.toolName,
              inputSummary: event.data.inputSummary,
              status: 'running',
              durationMs: null,
              summary: null,
              persistedAnalysisId: null,
              requiresPersistenceConfirmation: false,
            }
            return { ...current, toolCalls: [...current.toolCalls, nextCall] }
          })
        } else if (event.type === 'tool_result') {
          setStreamingDraft((current) => {
            if (!current) return current
            const updated = current.toolCalls.map((call) =>
              call.toolCallId === event.data.toolCallId
                ? {
                    ...call,
                    status: event.data.status,
                    durationMs: event.data.durationMs,
                    summary: event.data.summary,
                    persistedAnalysisId: event.data.persistedAnalysisId,
                    requiresPersistenceConfirmation: event.data.requiresPersistenceConfirmation,
                  }
                : call,
            )
            return {
              ...current,
              toolCalls: updated,
              persistedAnalysisId: event.data.persistedAnalysisId ?? current.persistedAnalysisId,
              requiresPersistenceConfirmation:
                current.requiresPersistenceConfirmation || event.data.requiresPersistenceConfirmation,
            }
          })
        } else if (event.type === 'text_delta') {
          setStreamingDraft((current) =>
            current ? { ...current, content: current.content + event.data.delta } : current,
          )
        } else if (event.type === 'evidence') {
          setStreamingDraft((current) =>
            current
              ? {
                  ...current,
                  citations: event.data.citations,
                  coverageAndLimitations: event.data.coverageAndLimitations,
                  hasInsufficientEvidence: event.data.hasInsufficientEvidence,
                }
              : current,
          )
          if (event.data.activeAnalysisId) {
            setContextAnalysisId(event.data.activeAnalysisId)
          }
        } else if (event.type === 'done') {
          const finalData = event.data
          if (finalData.requiresPersistenceConfirmation) {
            setPendingPersistencePrompt(content)
          }
          if (finalData.persistedAnalysisId) {
            onPersistedAnalysisCreated(finalData.persistedAnalysisId)
          }
          setStreamingDraft((current) => {
            const assistantMsg: AiMessageRecord = {
              id: finalData.assistantMessageId,
              conversationId: targetConvId,
              role: 'assistant',
              content: current?.content ?? '',
              metadata: {
                runId: finalData.runId,
                mode: finalData.mode,
                providerKind: finalData.providerKind,
                requestedModelId: finalData.requestedModelId,
                resolvedModelId: finalData.resolvedModelId,
                latencyMs: finalData.latencyMs,
                ttftMs: finalData.ttftMs,
                usage: finalData.usage,
                toolCalls: finalData.toolCalls,
                citations: finalData.citations,
                coverageAndLimitations: finalData.coverageAndLimitations,
                hasInsufficientEvidence: finalData.hasInsufficientEvidence,
                disclaimer: finalData.disclaimer,
                persistedAnalysisId: finalData.persistedAnalysisId,
                requiresPersistenceConfirmation: finalData.requiresPersistenceConfirmation,
              },
              createdAt: new Date().toISOString(),
            }
            setMessages((prev) => [...prev, assistantMsg])
            return null
          })
          if (showRuns) loadRuns(targetConvId)
          void listAiConversations(20)
            .then((res) => setConversations(res.items))
            .catch(() => undefined)
        } else if (event.type === 'error') {
          setConversationError(event.data.message)
          setStreamingDraft(null)
        }
      }

      try {
        await streamConversationMessage(
          targetConvId,
          {
            content,
            mode: selectedMode,
            activeAreaId: contextAreaId || null,
            activeAnalysisId: contextAnalysisId || null,
            allowPersistSnapshot,
          },
          applyEvent,
          controller.signal,
        )
      } catch (error) {
        if (controller.signal.aborted) {
          setStreamingDraft(null)
          return
        }
        setStreamingDraft(null)
        setConversationError(
          error instanceof Error ? error.message : 'Falha ao executar turno do assistente.',
        )
      } finally {
        if (streamAbortRef.current === controller) {
          streamAbortRef.current = null
        }
        setIsStreaming(false)
      }
    },
    [
      contextAnalysisId,
      contextAreaId,
      isStreaming,
      loadRuns,
      onPersistedAnalysisCreated,
      selectedConversationId,
      selectedMode,
      showRuns,
    ],
  )

  const shortId = analysis ? analysis.id.slice(0, 8) : null
  const synthesisCitations = new Map(
    (synthesis?.citations ?? []).map((citation) => [citation.id, citation]),
  )
  const queryCitations = new Map(
    (queryResult?.citations ?? []).map((citation) => [citation.id, citation]),
  )
  const trimmedQuestion = question.trim()
  const effectiveCompareId =
    compareId && otherSnapshots.some((item) => item.id === compareId)
      ? compareId
      : (otherSnapshots[0]?.id ?? '')

  const allSnapshotsForContext: Array<{ id: string; label: string }> = []
  if (analysis) {
    allSnapshotsForContext.push({
      id: analysis.id,
      label: `#${analysis.id.slice(0, 8)} • ${analysis.target.areaName ?? 'Geometria avulsa'} (atual)`,
    })
  }
  for (const item of otherSnapshots) {
    if (!allSnapshotsForContext.some((existing) => existing.id === item.id)) {
      allSnapshotsForContext.push({
        id: item.id,
        label: `#${item.id.slice(0, 8)} • ${item.target.areaName ?? 'Geometria avulsa'} (${
          item.summary.score !== null ? `${item.summary.score}/100` : 'Inconclusivo'
        })`,
      })
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-2 sm:p-5"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="risk-ai-dialog-title"
        className="flex h-[92dvh] max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl"
      >
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-[#eef3ea] px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Sparkles className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="risk-ai-dialog-title"
                className="truncate text-sm font-semibold text-foreground sm:text-base"
              >
                Assistente IA{shortId ? ` • #${shortId}` : ''}
              </h2>
              <p className="truncate text-[11px] text-muted-foreground">
                {selectedMode === 'llm' && activeProvider
                  ? `LLM ativa: ${activeProvider.providerKind} / ${activeProvider.modelId}`
                  : 'Modo determinístico (sem LLM) — explicação por regras'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenSettings}
              aria-label="Configurar provedor de IA"
              className="h-8 text-xs"
            >
              <Settings2 className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Config. IA</span>
            </Button>
            {activeTab === 'guided' && analysis && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={synthesisLoading}
                onClick={onRefreshSynthesis}
                aria-label="Atualizar síntese de IA"
                className="h-8 text-xs"
              >
                {synthesisLoading ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">Atualizar</span>
              </Button>
            )}
            <Button
              ref={closeButtonRef}
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              aria-label="Fechar assistente de IA"
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </header>

        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-1.5">
          <div className="flex items-center gap-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              aria-pressed={activeTab === 'chat'}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors ${
                activeTab === 'chat'
                  ? 'bg-background text-primary shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Bot className="size-3.5" aria-hidden="true" />
              Agente Conversacional
            </button>
            <button
              type="button"
              disabled={!analysis}
              onClick={() => setActiveTab('guided')}
              aria-pressed={activeTab === 'guided'}
              title={
                analysis
                  ? 'Síntese executiva e consultas guiadas da análise aberta'
                  : 'Abra uma análise de risco para usar síntese executiva e consultas guiadas'
              }
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                activeTab === 'guided'
                  ? 'bg-background text-primary shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              Síntese & Guiadas
            </button>
          </div>
          {activeTab === 'chat' && (
            <button
              type="button"
              onClick={() => {
                const next = !showRuns
                setShowRuns(next)
                if (next) loadRuns(selectedConversationId || undefined)
              }}
              aria-label="Alternar painel de execuções recentes"
              className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <Activity className="size-3" aria-hidden="true" />
              <span className="hidden sm:inline">Execuções</span>
              {showRuns ? (
                <ChevronUp className="size-3" aria-hidden="true" />
              ) : (
                <ChevronDown className="size-3" aria-hidden="true" />
              )}
            </button>
          )}
        </div>

        {activeTab === 'chat' ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="shrink-0 space-y-2 border-b border-border bg-muted/15 px-4 py-2.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  id="ai-conversation-select"
                  name="aiConversationId"
                  aria-label="Selecionar conversa salva"
                  value={selectedConversationId}
                  disabled={conversationsLoading || isStreaming}
                  onChange={(event) => handleSelectConversation(event.target.value)}
                  className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-[11px] text-foreground"
                >
                  {conversations.length === 0 && <option value="">Nova conversa</option>}
                  {conversations.map((conv) => (
                    <option key={conv.id} value={conv.id}>
                      {conv.title} ({conv.messageCount})
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={conversationsLoading || isStreaming}
                  onClick={() => void handleNewConversation()}
                  className="h-7 px-2 text-[11px]"
                >
                  <MessageSquarePlus className="size-3" aria-hidden="true" />
                  Nova
                </Button>
                {selectedConversationId && !confirmDeleteConv && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={isStreaming}
                    onClick={() => setConfirmDeleteConv(true)}
                    aria-label="Excluir conversa atual"
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                )}
                {confirmDeleteConv && (
                  <div className="flex items-center gap-1 rounded border border-red-200 bg-red-50 px-1.5 py-0.5">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteConv(false)}
                      className="text-[10px] text-muted-foreground hover:text-foreground"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteCurrentConversation()}
                      className="text-[10px] font-semibold text-destructive hover:underline"
                    >
                      Excluir
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                <select
                  id="ai-agent-mode"
                  name="aiAgentMode"
                  aria-label="Modo de execução do assistente"
                  value={selectedMode}
                  disabled={isStreaming}
                  onChange={(event) => setModeOverride(event.target.value as AiConversationMode)}
                  className="h-7 rounded-md border border-input bg-background px-2 text-[11px] text-foreground"
                >
                  <option value="llm">
                    LLM ({activeProvider ? `${activeProvider.providerKind}/${activeProvider.modelId}` : 'nenhuma ativa'})
                  </option>
                  <option value="deterministic_no_llm">Modo determinístico (sem LLM)</option>
                </select>
                <select
                  id="ai-context-area"
                  name="aiContextAreaId"
                  aria-label="Área de interesse de contexto"
                  value={contextAreaId}
                  disabled={isStreaming}
                  onChange={(event) => setContextAreaId(event.target.value)}
                  className="h-7 rounded-md border border-input bg-background px-2 text-[11px] text-foreground"
                >
                  <option value="">Sem área fixa</option>
                  {savedAreas.map((area) => (
                    <option key={area.properties.id} value={area.properties.id}>
                      Área: {area.properties.name}
                    </option>
                  ))}
                </select>
                <select
                  id="ai-context-analysis"
                  name="aiContextAnalysisId"
                  aria-label="Análise de risco de contexto"
                  value={contextAnalysisId}
                  disabled={isStreaming}
                  onChange={(event) => setContextAnalysisId(event.target.value)}
                  className="h-7 rounded-md border border-input bg-background px-2 text-[11px] text-foreground"
                >
                  <option value="">Sem análise fixa</option>
                  {allSnapshotsForContext.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>

              {selectedMode === 'llm' && !activeProvider && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-950"
                >
                  <span>
                    Nenhum provedor LLM ativo (não há fallback silencioso). Configure um provedor
                    ou alterne explicitamente para <strong>Modo determinístico (sem LLM)</strong>.
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onOpenSettings}
                    className="h-6 bg-white px-2 text-[10px]"
                  >
                    Config. IA
                  </Button>
                </div>
              )}
            </div>

            {showRuns && (
              <div className="max-h-40 shrink-0 overflow-y-auto border-b border-border bg-muted/20 px-4 py-2 text-[10px]">
                <div className="mb-1 flex items-center justify-between">
                  <span className="font-semibold text-foreground">
                    Métricas recentes (/ai/runs)
                  </span>
                  <button
                    type="button"
                    onClick={() => loadRuns(selectedConversationId || undefined)}
                    className="text-primary hover:underline"
                  >
                    Atualizar
                  </button>
                </div>
                {runsLoading ? (
                  <p className="text-muted-foreground">Carregando métricas...</p>
                ) : runs.length === 0 ? (
                  <p className="text-muted-foreground">Nenhuma execução registrada ainda.</p>
                ) : (
                  <ul className="space-y-1">
                    {runs.map((run) => (
                      <li
                        key={run.id}
                        className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded border border-border bg-background px-2 py-1"
                      >
                        <span className="font-medium text-foreground">{run.operation}</span>
                        <span className="font-mono text-muted-foreground">
                          {run.requestedModelId}
                          {run.resolvedModelId && run.resolvedModelId !== run.requestedModelId
                            ? ` → ${run.resolvedModelId}`
                            : ''}
                        </span>
                        <span
                          className={`rounded px-1 text-[9px] font-medium ${
                            run.status === 'succeeded'
                              ? 'bg-emerald-50 text-emerald-900'
                              : 'bg-red-50 text-red-900'
                          }`}
                        >
                          {run.status}
                        </span>
                        <span className="tabular-nums text-muted-foreground">
                          {run.latencyMs} ms
                          {run.ttftMs !== null ? ` (TTFT ${run.ttftMs} ms)` : ''}
                        </span>
                        {run.usage?.totalTokens !== null && run.usage?.totalTokens !== undefined && (
                          <span className="tabular-nums text-muted-foreground">
                            {run.usage.totalTokens} tok
                          </span>
                        )}
                        <span className="ml-auto text-muted-foreground">
                          {formatRunDate(run.createdAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 text-xs">
              {conversationsLoading && messages.length === 0 && (
                <div className="flex items-center justify-center gap-2 py-8 text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Carregando conversa...
                </div>
              )}

              {!conversationsLoading && messages.length === 0 && !streamingDraft && (
                <div className="space-y-3 rounded-lg border border-dashed border-border bg-muted/10 p-4">
                  <p className="font-medium text-foreground">
                    Pergunte em linguagem natural sobre suas áreas, camadas, riscos e linhagem.
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    O agente seleciona dinamicamente as ferramentas determinísticas do AgroRisk AI
                    (PostGIS/WFS), exibe cada chamada em tempo real e nunca persiste novas análises
                    sem sua autorização explícita.
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {STARTER_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={isStreaming}
                        onClick={() => void sendMessage(prompt)}
                        className="rounded-md border border-border bg-background px-2.5 py-1.5 text-left text-[11px] text-foreground transition-colors hover:bg-muted"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((message) => {
                if (message.role === 'user') {
                  return (
                    <div key={message.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-lg bg-primary px-3 py-2 text-primary-foreground shadow-xs">
                        <p className="whitespace-pre-wrap leading-relaxed">{message.content}</p>
                      </div>
                    </div>
                  )
                }
                const meta = message.metadata ?? {}
                const toolCalls = meta.toolCalls ?? []
                const citations = meta.citations ?? []
                const limitations = meta.coverageAndLimitations ?? []
                return (
                  <article
                    key={message.id}
                    className="space-y-2 rounded-lg border border-border bg-muted/15 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                      <span
                        className={`rounded border px-1.5 py-0.5 font-medium ${
                          meta.mode === 'deterministic_no_llm'
                            ? 'border-amber-300 bg-amber-50 text-amber-950'
                            : 'border-emerald-300 bg-emerald-50 text-emerald-900'
                        }`}
                      >
                        {meta.mode === 'deterministic_no_llm'
                          ? 'Modo determinístico (sem LLM)'
                          : 'LLM'}
                        {meta.requestedModelId ? ` • ${meta.requestedModelId}` : ''}
                        {meta.resolvedModelId && meta.resolvedModelId !== meta.requestedModelId
                          ? ` → ${meta.resolvedModelId}`
                          : ''}
                      </span>
                      <div className="flex flex-wrap items-center gap-2 tabular-nums text-muted-foreground">
                        {meta.latencyMs !== null && meta.latencyMs !== undefined && (
                          <span className="inline-flex items-center gap-0.5">
                            <Clock className="size-2.5" aria-hidden="true" />
                            {meta.latencyMs} ms
                            {meta.ttftMs !== null && meta.ttftMs !== undefined
                              ? ` (TTFT ${meta.ttftMs} ms)`
                              : ''}
                          </span>
                        )}
                        {meta.usage?.totalTokens !== null && meta.usage?.totalTokens !== undefined && (
                          <span>{meta.usage.totalTokens} tokens</span>
                        )}
                      </div>
                    </div>

                    <ToolTimeline toolCalls={toolCalls} />

                    {message.content && (
                      <p className="whitespace-pre-wrap leading-relaxed text-foreground">
                        {message.content}
                      </p>
                    )}

                    {limitations.length > 0 && (
                      <div
                        role="alert"
                        className="space-y-1 rounded border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-950"
                      >
                        <p className="flex items-center gap-1 font-semibold">
                          <AlertTriangle className="size-3.5 text-amber-700" aria-hidden="true" />
                          Cobertura e limitações ({limitations.length})
                        </p>
                        <ul className="list-disc space-y-0.5 pl-4">
                          {limitations.map((note) => (
                            <li key={note}>{note}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <CitationPills citations={citations} onFocusCitation={onFocusCitation} />

                    {meta.persistedAnalysisId && (
                      <p className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-900">
                        <Save className="size-3" aria-hidden="true" />
                        Snapshot salvo no histórico: #{meta.persistedAnalysisId.slice(0, 8)}
                      </p>
                    )}

                    {meta.disclaimer && (
                      <p className="text-[10px] text-muted-foreground">{meta.disclaimer}</p>
                    )}
                  </article>
                )
              })}

              {streamingDraft && (
                <article className="space-y-2 rounded-lg border border-primary/35 bg-primary/5 p-3">
                  <div className="flex items-center gap-2 text-[10px] font-medium text-primary">
                    <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                    <span>{streamingDraft.statusMessage}</span>
                    {streamingDraft.requestedModelId && (
                      <span className="font-mono text-muted-foreground">
                        ({streamingDraft.requestedModelId})
                      </span>
                    )}
                  </div>
                  <ToolTimeline toolCalls={streamingDraft.toolCalls} />
                  {streamingDraft.content && (
                    <p className="whitespace-pre-wrap leading-relaxed text-foreground">
                      {streamingDraft.content}
                    </p>
                  )}
                  <CitationPills
                    citations={streamingDraft.citations}
                    onFocusCitation={onFocusCitation}
                  />
                </article>
              )}

              {pendingPersistencePrompt && !isStreaming && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-950"
                >
                  <span>
                    O assistente solicitou confirmação explícita antes de persistir a nova análise
                    no histórico.
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void sendMessage(pendingPersistencePrompt, true)}
                    className="h-7 bg-primary text-[11px] text-primary-foreground hover:bg-primary/90"
                  >
                    <Save className="size-3" aria-hidden="true" />
                    Autorizar e salvar snapshot
                  </Button>
                </div>
              )}

              {conversationError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[11px] text-red-950"
                >
                  {conversationError}
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            <form
              className="flex shrink-0 flex-col gap-1.5 border-t border-border bg-background px-4 py-3 sm:flex-row sm:items-end"
              onSubmit={(event) => {
                event.preventDefault()
                void sendMessage(chatInput)
              }}
            >
              <textarea
                id="ai-chat-input"
                name="aiChatMessage"
                rows={2}
                maxLength={2000}
                value={chatInput}
                disabled={isStreaming}
                onChange={(event) => setChatInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    void sendMessage(chatInput)
                  }
                }}
                placeholder="Faça uma pergunta aberta sobre suas áreas, camadas, riscos ou comparações..."
                aria-label="Mensagem para o assistente conversacional de IA"
                className="min-h-14 flex-1 resize-none rounded-md border border-input bg-background px-2.5 py-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
              />
              <div className="flex shrink-0 gap-1.5 sm:flex-col">
                {isStreaming ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => streamAbortRef.current?.abort()}
                    className="h-8 text-xs"
                  >
                    <Square className="size-3" aria-hidden="true" />
                    Parar
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!chatInput.trim()}
                    className="h-8 bg-primary text-xs text-primary-foreground hover:bg-primary/90"
                  >
                    <Send className="size-3.5" aria-hidden="true" />
                    Enviar
                  </Button>
                )}
              </div>
            </form>
          </div>
        ) : (
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs sm:p-5">
            {analysis && (
              <>
                <section aria-label="Síntese executiva assistiva" className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                      Síntese Executiva
                    </h3>
                    {synthesis && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-medium">
                        <span
                          className={`rounded border px-2 py-0.5 ${MODE_BADGE[synthesis.provider.mode].className}`}
                        >
                          {MODE_BADGE[synthesis.provider.mode].label} ({synthesis.provider.model})
                        </span>
                        {synthesis.grounding.hasInsufficientEvidence ? (
                          <span className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-950">
                            <AlertTriangle className="size-3 text-amber-700" aria-hidden="true" />
                            Evidência insuficiente
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-emerald-900">
                            <CheckCircle2 className="size-3 text-emerald-700" aria-hidden="true" />
                            Ancorado ({synthesis.grounding.citedCount}/{synthesis.grounding.evidencePacketCount})
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {synthesisLoading && (
                    <div className="flex items-center justify-center gap-2 rounded-lg border border-border bg-muted/20 py-8 text-muted-foreground">
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      Gerando síntese executiva ancorada em evidências...
                    </div>
                  )}

                  {synthesisError && !synthesisLoading && (
                    <div
                      role="alert"
                      className="rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-red-950"
                    >
                      {synthesisError}
                    </div>
                  )}

                  {synthesis && !synthesisLoading && (
                    <div className="space-y-3">
                      <p className="rounded-lg border border-border bg-muted/20 p-3 leading-relaxed text-foreground">
                        {synthesis.executiveSummary}
                      </p>

                      {synthesis.coverageAndLimitations.length > 0 && (
                        <div
                          role="alert"
                          className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-[11px] text-amber-950"
                        >
                          <p className="flex items-center gap-1.5 font-semibold">
                            <AlertTriangle className="size-3.5 text-amber-700" aria-hidden="true" />
                            Cobertura e limitações ({synthesis.coverageAndLimitations.length})
                          </p>
                          <ul className="list-disc space-y-0.5 pl-5">
                            {synthesis.coverageAndLimitations.map((note) => (
                              <li key={note}>{note}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {synthesis.findings.length > 0 && (
                        <div className="space-y-1.5">
                          <h4 className="font-semibold text-foreground">Achados explicados</h4>
                          <ul className="space-y-2">
                            {synthesis.findings.map((finding, idx) => (
                              <li
                                key={`${finding.title}:${idx}`}
                                className={`rounded-lg border p-2.5 ${FINDING_TONE[finding.severity]}`}
                              >
                                <p className="font-semibold text-foreground">{finding.title}</p>
                                <p className="mt-0.5 leading-snug text-muted-foreground">
                                  {finding.explanation}
                                </p>
                                <CitationIdPills
                                  citationIds={finding.citationIds}
                                  citationMap={synthesisCitations}
                                  onFocusCitation={onFocusCitation}
                                />
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {synthesis.recommendedActions.length > 0 && (
                        <div className="space-y-1 rounded-lg border border-border bg-background p-3">
                          <h4 className="font-semibold text-foreground">Ações recomendadas</h4>
                          <ul className="list-disc space-y-0.5 pl-5 text-[11px] text-muted-foreground">
                            {synthesis.recommendedActions.map((action) => (
                              <li key={action}>{action}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <p className="text-[10px] leading-snug text-muted-foreground">
                        {synthesis.grounding.disclaimer}
                        {synthesis.grounding.blockedCitationCount > 0
                          ? ` • ${synthesis.grounding.blockedCitationCount} citação(ões) não verificada(s) bloqueada(s).`
                          : ''}
                        {synthesis.provider.fallbackReason
                          ? ` • Fallback acionado (${synthesis.provider.fallbackReason}).`
                          : ''}
                      </p>
                    </div>
                  )}
                </section>

                <section
                  aria-label="Consultas guiadas com IA"
                  className="space-y-3 border-t border-border pt-4"
                >
                  <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                    Consultas Guiadas
                  </h3>

                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_INTENTS.map(({ intent, label }) => (
                      <Button
                        key={intent}
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={queryLoading}
                        onClick={() => onRunQuery({ intent })}
                        className="h-7 text-[11px]"
                      >
                        {label}
                      </Button>
                    ))}
                  </div>

                  {otherSnapshots.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        id="ai-compare-select"
                        name="aiCompareId"
                        aria-label="Selecionar análise base para comparação guiada"
                        value={effectiveCompareId}
                        onChange={(event) => setCompareId(event.target.value)}
                        className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        {otherSnapshots.map((item) => (
                          <option key={item.id} value={item.id}>
                            #{item.id.slice(0, 8)} • {item.target.areaName ?? 'Geometria avulsa'} (
                            {item.summary.score !== null ? `${item.summary.score}/100` : 'Inconclusivo'})
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={queryLoading || !effectiveCompareId}
                        onClick={() =>
                          onRunQuery({
                            intent: 'compare_changes',
                            compareWithAnalysisId: effectiveCompareId,
                          })
                        }
                        className="h-8 shrink-0 text-[11px]"
                      >
                        <GitCompareArrows className="size-3.5" aria-hidden="true" />
                        Comparar mudanças
                      </Button>
                    </div>
                  )}

                  <form
                    className="flex flex-col gap-1.5 sm:flex-row sm:items-center"
                    onSubmit={(event) => {
                      event.preventDefault()
                      if (trimmedQuestion.length < 3 || queryLoading) return
                      onRunQuery({ intent: 'custom', question: trimmedQuestion })
                    }}
                  >
                    <input
                      id="ai-custom-question"
                      name="aiQuestion"
                      type="text"
                      maxLength={400}
                      value={question}
                      onChange={(event) => setQuestion(event.target.value)}
                      placeholder="Faça uma pergunta objetiva sobre esta análise..."
                      aria-label="Pergunta guiada sobre a análise de risco"
                      className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={queryLoading || trimmedQuestion.length < 3}
                      className="h-8 shrink-0 bg-primary text-xs text-primary-foreground hover:bg-primary/90 sm:w-auto"
                    >
                      {queryLoading ? (
                        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Send className="size-3.5" aria-hidden="true" />
                      )}
                      Perguntar
                    </Button>
                  </form>

                  {queryError && !queryLoading && (
                    <div
                      role="alert"
                      className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-red-950"
                    >
                      {queryError}
                    </div>
                  )}

                  {queryResult && !queryLoading && (
                    <div className="space-y-2.5 rounded-lg border border-border bg-muted/15 p-3">
                      {!queryResult.answeredWithEvidence && queryResult.outOfScopeNotice && (
                        <div
                          role="alert"
                          className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-950"
                        >
                          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden="true" />
                          <span>{queryResult.outOfScopeNotice}</span>
                        </div>
                      )}

                      {(!queryResult.outOfScopeNotice ||
                        queryResult.answer !== queryResult.outOfScopeNotice) && (
                        <p className="leading-relaxed text-foreground">{queryResult.answer}</p>
                      )}

                      {queryResult.coverageAndLimitations.length > 0 && (
                        <div
                          role="alert"
                          className="space-y-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-950"
                        >
                          <p className="flex items-center gap-1.5 font-semibold">
                            <AlertTriangle className="size-3.5 text-amber-700" aria-hidden="true" />
                            Cobertura e limitações ({queryResult.coverageAndLimitations.length})
                          </p>
                          <ul className="list-disc space-y-0.5 pl-5">
                            {queryResult.coverageAndLimitations.map((note) => (
                              <li key={note}>{note}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {queryResult.keyPoints.length > 0 && (
                        <ul className="space-y-1.5">
                          {queryResult.keyPoints.map((point, idx) => (
                            <li
                              key={`${point.title}:${idx}`}
                              className={`rounded border p-2 ${FINDING_TONE[point.severity]}`}
                            >
                              <p className="font-semibold text-foreground">{point.title}</p>
                              <p className="mt-0.5 text-muted-foreground">{point.explanation}</p>
                              <CitationIdPills
                                citationIds={point.citationIds}
                                citationMap={queryCitations}
                                onFocusCitation={onFocusCitation}
                              />
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
