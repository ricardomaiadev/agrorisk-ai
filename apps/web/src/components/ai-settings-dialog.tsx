import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  ListChecks,
  Loader2,
  Pencil,
  PlugZap,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type {
  AiDiscoveredModelsResponse,
  AiModelLifecycle,
  AiProviderCatalogItem,
  AiProviderConfigView,
  AiProviderTestResponse,
  AiProviderType,
  AiSuggestedModel,
  CreateAiProviderPayload,
  UpdateAiProviderPayload,
} from '@/types/ai-provider'

const LIFECYCLE_BADGE: Record<AiModelLifecycle, { label: string; className: string } | null> = {
  recommended: {
    label: 'Recomendado',
    className: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  },
  stable: null,
  preview: {
    label: 'Preview',
    className: 'border-sky-300 bg-sky-50 text-sky-900',
  },
  legacy: {
    label: 'Legado',
    className: 'border-amber-300 bg-amber-50 text-amber-950',
  },
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Nunca testado'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

type FormState = {
  mode: 'create' | 'edit'
  editingId: string | null
  name: string
  providerKind: AiProviderType
  modelId: string
  baseUrl: string
  apiKey: string
  clearApiKey: boolean
  timeoutMs: string
  maxOutputTokens: string
  isActive: boolean
}

function defaultFormForCatalog(catalog: AiProviderCatalogItem[], kind: AiProviderType = 'gemini'): FormState {
  const item = catalog.find((entry) => entry.kind === kind) ?? catalog[0]
  return {
    mode: 'create',
    editingId: null,
    name: item ? `${item.label} Principal` : 'Gemini Principal',
    providerKind: item?.kind ?? 'gemini',
    modelId: item?.suggestedModels[0]?.id ?? '',
    baseUrl: item?.defaultBaseUrl ?? '',
    apiKey: '',
    clearApiKey: false,
    timeoutMs: '30000',
    maxOutputTokens: '2048',
    isActive: true,
  }
}

type AiSettingsDialogProps = {
  open: boolean
  loading: boolean
  saving: boolean
  errorMessage: string | null
  activeMode: 'llm' | 'deterministic_no_llm'
  encryptionMode: 'env_key' | 'local_keyfile' | null
  catalog: AiProviderCatalogItem[]
  providers: AiProviderConfigView[]
  testingProviderId: string | null
  discoveringProviderId: string | null
  lastTestResult: AiProviderTestResponse | null
  discoveredModels: { providerId: string; data: AiDiscoveredModelsResponse } | null
  onClose: () => void
  onRefresh: () => void
  onCreate: (payload: CreateAiProviderPayload) => Promise<boolean>
  onUpdate: (id: string, payload: UpdateAiProviderPayload) => Promise<boolean>
  onDelete: (id: string) => void
  onActivate: (id: string) => void
  onDeactivateAll: () => void
  onTest: (id: string) => void
  onDiscoverModels: (id: string) => void
}

export function AiSettingsDialog({
  open,
  loading,
  saving,
  errorMessage,
  activeMode,
  encryptionMode,
  catalog,
  providers,
  testingProviderId,
  discoveringProviderId,
  lastTestResult,
  discoveredModels,
  onClose,
  onRefresh,
  onCreate,
  onUpdate,
  onDelete,
  onActivate,
  onDeactivateAll,
  onTest,
  onDiscoverModels,
}: AiSettingsDialogProps) {
  const [form, setForm] = useState<FormState | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)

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

  if (!open) return null

  const activeProvider = providers.find((item) => item.isActive) ?? null
  const selectedCatalogItem = form
    ? (catalog.find((item) => item.kind === form.providerKind) ?? null)
    : null

  const availableModelsForForm: AiSuggestedModel[] = (() => {
    if (!form || !selectedCatalogItem) return []
    const live =
      form.mode === 'edit' && discoveredModels?.providerId === form.editingId
        ? discoveredModels.data.models
        : []
    const merged = new Map<string, AiSuggestedModel>()
    for (const model of [...live, ...selectedCatalogItem.suggestedModels]) {
      if (!merged.has(model.id)) merged.set(model.id, model)
    }
    return [...merged.values()]
  })()

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!form) return
    const name = form.name.trim()
    const modelId = form.modelId.trim()
    const baseUrl = form.baseUrl.trim()
    const timeoutMs = Number(form.timeoutMs)
    const maxOutputTokens = Number(form.maxOutputTokens)

    if (!name || !modelId) {
      setFormError('Informe um nome amigável e o identificador do modelo.')
      return
    }
    if (selectedCatalogItem?.requiresCustomBaseUrl && !baseUrl) {
      setFormError('Informe a URL base do endpoint OpenAI-compatible.')
      return
    }
    if (
      form.mode === 'create' &&
      selectedCatalogItem?.requiresApiKey &&
      !form.apiKey.trim()
    ) {
      setFormError('Informe a chave de API do provedor (armazenada cifrada no backend).')
      return
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120000) {
      setFormError('Timeout deve estar entre 1.000 e 120.000 ms.')
      return
    }
    if (!Number.isInteger(maxOutputTokens) || maxOutputTokens < 128 || maxOutputTokens > 16384) {
      setFormError('Máximo de tokens deve estar entre 128 e 16.384.')
      return
    }

    setFormError(null)
    let ok = false
    if (form.mode === 'create') {
      ok = await onCreate({
        name,
        providerKind: form.providerKind,
        modelId,
        baseUrl: baseUrl || null,
        apiKey: form.apiKey.trim() || null,
        timeoutMs,
        maxOutputTokens,
        isActive: form.isActive,
      })
    } else if (form.editingId) {
      const original = providers.find((item) => item.id === form.editingId)
      const payload: UpdateAiProviderPayload = {
        name,
        modelId,
        baseUrl: baseUrl || null,
        timeoutMs,
        maxOutputTokens,
      }
      if (original && form.providerKind !== original.providerKind) {
        payload.providerKind = form.providerKind
      }
      if (form.clearApiKey) {
        payload.clearApiKey = true
      } else if (form.apiKey.trim()) {
        payload.apiKey = form.apiKey.trim()
      }
      ok = await onUpdate(form.editingId, payload)
    }

    if (ok) {
      setForm(null)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-settings-dialog-title"
        className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl"
      >
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-[#eef3ea] px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Settings2 className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="ai-settings-dialog-title"
                className="truncate text-sm font-semibold text-foreground sm:text-base"
              >
                Configuração de Provedores de IA
              </h2>
              <p className="truncate text-[11px] text-muted-foreground">
                Restrito ao ambiente local • Chaves cifradas com AES-256-GCM no backend
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={onRefresh}
              aria-label="Atualizar lista de provedores de IA"
              className="h-8 text-xs"
            >
              {loading ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="size-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">Atualizar</span>
            </Button>
            <Button
              ref={closeButtonRef}
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              aria-label="Fechar configuração de IA"
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs sm:p-5">
          <section className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/25 p-3">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                Modo atual do Assistente
              </p>
              {activeMode === 'llm' && activeProvider ? (
                <p className="mt-0.5 flex items-center gap-1.5 font-semibold text-emerald-900">
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
                  <span>
                    LLM ativa: {activeProvider.name} ({activeProvider.modelId})
                  </span>
                </p>
              ) : (
                <p className="mt-0.5 flex items-center gap-1.5 font-semibold text-amber-950">
                  <AlertTriangle className="size-4 shrink-0 text-amber-700" aria-hidden="true" />
                  <span>Modo determinístico (sem LLM — síntese por regras)</span>
                </p>
              )}
              {encryptionMode && (
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  Cofre AES-256-GCM:{' '}
                  {encryptionMode === 'env_key'
                    ? 'AI_ENCRYPTION_KEY (variável de ambiente)'
                    : 'chave local protegida fora do repositório (~/.config/agrorisk-ai)'}
                </p>
              )}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {activeMode === 'llm' && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onDeactivateAll}
                  className="h-7 text-[11px]"
                >
                  Usar modo sem LLM
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setFormError(null)
                  setForm(defaultFormForCatalog(catalog, 'gemini'))
                }}
                className="h-7 bg-primary text-[11px] text-primary-foreground hover:bg-primary/90"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                Novo provedor
              </Button>
            </div>
          </section>

          {errorMessage && (
            <div
              role="alert"
              className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-red-950"
            >
              {errorMessage}
            </div>
          )}

          {lastTestResult && (
            <div
              role="status"
              className={`rounded-lg border p-3 text-[11px] ${
                lastTestResult.ok
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-red-300 bg-red-50 text-red-950'
              }`}
            >
              <p className="flex items-center gap-1.5 font-semibold">
                {lastTestResult.ok ? (
                  <CheckCircle2 className="size-4 text-emerald-700" aria-hidden="true" />
                ) : (
                  <XCircle className="size-4 text-red-700" aria-hidden="true" />
                )}
                <span>
                  Teste de {lastTestResult.provider.name}:{' '}
                  {lastTestResult.ok ? 'Conexão aprovada' : 'Falha na conexão'} ({lastTestResult.latencyMs} ms)
                </span>
              </p>
              <p className="mt-1">
                Tool Calling:{' '}
                <strong>{lastTestResult.supportsToolCalling ? 'Suportado' : 'Não confirmado'}</strong>
                {lastTestResult.usage?.totalTokens !== null && lastTestResult.usage?.totalTokens !== undefined
                  ? ` • Tokens: ${lastTestResult.usage.totalTokens}`
                  : ''}
              </p>
              <p className="mt-0.5 font-mono text-[10px]">
                Solicitado: {lastTestResult.requestedModelId}
                {lastTestResult.resolvedModelId
                  ? ` • Efetivo: ${lastTestResult.resolvedModelId}`
                  : ' • Efetivo: não informado pelo provedor'}
              </p>
              {lastTestResult.error && (
                <p className="mt-1 font-medium text-red-900">{lastTestResult.error}</p>
              )}
            </div>
          )}

          {form && (
            <form
              onSubmit={(event) => {
                void handleSubmit(event)
              }}
              className="space-y-3 rounded-lg border border-primary/40 bg-primary/5 p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-foreground">
                  {form.mode === 'create' ? 'Cadastrar provedor / modelo' : 'Editar configuração'}
                </h3>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setForm(null)
                    setFormError(null)
                  }}
                  className="h-6 px-2 text-[11px]"
                >
                  Cancelar
                </Button>
              </div>

              {formError && (
                <p role="alert" className="text-[11px] font-medium text-destructive">
                  {formError}
                </p>
              )}

              {form.mode === 'edit' && (
                <p className="rounded border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[10px] text-amber-950">
                  Alterar provedor, modelo, URL base, credencial ou limites invalida o resultado
                  anterior do teste de conexão e de Tool Calling até nova validação.
                </p>
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="ai-provider-kind" className="text-[11px] font-medium text-foreground">
                    Provedor
                  </label>
                  <select
                    id="ai-provider-kind"
                    name="providerKind"
                    value={form.providerKind}
                    onChange={(event) => {
                      const nextKind = event.target.value as AiProviderType
                      const entry = catalog.find((item) => item.kind === nextKind)
                      setForm((current) =>
                        current
                          ? {
                              ...current,
                              providerKind: nextKind,
                              name:
                                current.mode === 'create' && entry
                                  ? `${entry.label} Principal`
                                  : current.name,
                              modelId: entry?.suggestedModels[0]?.id ?? '',
                              baseUrl: entry?.defaultBaseUrl ?? '',
                            }
                          : current,
                      )
                    }}
                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                  >
                    {catalog.map((item) => (
                      <option key={item.kind} value={item.kind}>
                        {item.label} (
                        {item.verificationStatus === 'real_homologated'
                          ? 'Homologado real'
                          : 'Testado com mocks'}
                        )
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="ai-provider-name" className="text-[11px] font-medium text-foreground">
                    Nome amigável
                  </label>
                  <input
                    id="ai-provider-name"
                    name="providerName"
                    type="text"
                    maxLength={80}
                    value={form.name}
                    onChange={(event) =>
                      setForm((current) => (current ? { ...current, name: event.target.value } : current))
                    }
                    className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="ai-provider-model" className="text-[11px] font-medium text-foreground">
                  Identificador do modelo (sugestão ou personalizado)
                </label>
                <input
                  id="ai-provider-model"
                  name="modelId"
                  type="text"
                  list="ai-provider-model-suggestions"
                  maxLength={160}
                  value={form.modelId}
                  onChange={(event) =>
                    setForm((current) => (current ? { ...current, modelId: event.target.value } : current))
                  }
                  placeholder="ex.: gemini-2.5-flash"
                  className="h-8 w-full rounded-md border border-input bg-background px-2.5 font-mono text-xs text-foreground"
                />
                <datalist id="ai-provider-model-suggestions">
                  {availableModelsForForm.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.label}
                    </option>
                  ))}
                </datalist>
                {availableModelsForForm.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {availableModelsForForm.slice(0, 8).map((model) => {
                      const badge = LIFECYCLE_BADGE[model.lifecycle]
                      return (
                        <button
                          key={model.id}
                          type="button"
                          onClick={() =>
                            setForm((current) => (current ? { ...current, modelId: model.id } : current))
                          }
                          className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-foreground hover:bg-muted"
                        >
                          <span>{model.id}</span>
                          {badge && (
                            <span className={`rounded border px-1 py-0 font-sans text-[9px] font-medium ${badge.className}`}>
                              {badge.label}
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>

              {(selectedCatalogItem?.requiresCustomBaseUrl ||
                form.providerKind === 'ollama' ||
                form.providerKind === 'openai_compatible') && (
                <div className="space-y-1">
                  <label htmlFor="ai-provider-base-url" className="text-[11px] font-medium text-foreground">
                    URL base do endpoint
                  </label>
                  <input
                    id="ai-provider-base-url"
                    name="baseUrl"
                    type="url"
                    value={form.baseUrl}
                    onChange={(event) =>
                      setForm((current) => (current ? { ...current, baseUrl: event.target.value } : current))
                    }
                    placeholder={selectedCatalogItem?.defaultBaseUrl ?? 'https://seu-servidor/v1'}
                    className="h-8 w-full rounded-md border border-input bg-background px-2.5 font-mono text-xs text-foreground"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    HTTPS obrigatório fora de loopback; IPs privados/metadata são bloqueados contra SSRF.
                  </p>
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor="ai-provider-api-key" className="text-[11px] font-medium text-foreground">
                  Chave de API {selectedCatalogItem?.requiresApiKey ? '(obrigatória)' : '(opcional)'}
                </label>
                <input
                  id="ai-provider-api-key"
                  name="apiKey"
                  type="password"
                  autoComplete="off"
                  disabled={form.clearApiKey}
                  value={form.apiKey}
                  onChange={(event) =>
                    setForm((current) => (current ? { ...current, apiKey: event.target.value } : current))
                  }
                  placeholder={
                    form.mode === 'edit'
                      ? 'Deixe em branco para manter a chave (obrigatório reenviar se trocar provedor/origem)'
                      : 'Cole a chave do provedor (nunca exibida novamente)'
                  }
                  className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground disabled:opacity-60"
                />
                {form.mode === 'edit' && (
                  <label className="flex items-center gap-1.5 pt-0.5 text-[10px] text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={form.clearApiKey}
                      onChange={(event) =>
                        setForm((current) =>
                          current ? { ...current, clearApiKey: event.target.checked, apiKey: '' } : current,
                        )
                      }
                      className="size-3 accent-primary"
                    />
                    Remover chave salva
                  </label>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label htmlFor="ai-provider-timeout" className="text-[11px] font-medium text-foreground">
                    Timeout (ms)
                  </label>
                  <input
                    id="ai-provider-timeout"
                    name="timeoutMs"
                    type="number"
                    min={1000}
                    max={120000}
                    value={form.timeoutMs}
                    onChange={(event) =>
                      setForm((current) => (current ? { ...current, timeoutMs: event.target.value } : current))
                    }
                    className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs tabular-nums text-foreground"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="ai-provider-max-tokens" className="text-[11px] font-medium text-foreground">
                    Max tokens de saída
                  </label>
                  <input
                    id="ai-provider-max-tokens"
                    name="maxOutputTokens"
                    type="number"
                    min={128}
                    max={16384}
                    value={form.maxOutputTokens}
                    onChange={(event) =>
                      setForm((current) =>
                        current ? { ...current, maxOutputTokens: event.target.value } : current,
                      )
                    }
                    className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs tabular-nums text-foreground"
                  />
                </div>
              </div>

              {form.mode === 'create' && (
                <label className="flex items-center gap-2 text-[11px] text-foreground">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(event) =>
                      setForm((current) => (current ? { ...current, isActive: event.target.checked } : current))
                    }
                    className="size-3.5 accent-primary"
                  />
                  Ativar esta configuração ao salvar
                </label>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving}
                  className="h-8 bg-primary text-xs text-primary-foreground hover:bg-primary/90"
                >
                  {saving && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                  {form.mode === 'create' ? 'Salvar provedor' : 'Salvar alterações'}
                </Button>
              </div>
            </form>
          )}

          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-foreground">
              Provedores cadastrados ({providers.length})
            </h3>

            {loading && providers.length === 0 && (
              <div className="flex items-center justify-center gap-2 py-8 text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Carregando configurações...
              </div>
            )}

            {!loading && providers.length === 0 && (
              <div className="rounded-lg border border-dashed border-border p-4 text-center text-muted-foreground">
                <KeyRound className="mx-auto mb-2 size-6 text-primary/50" aria-hidden="true" />
                <p className="font-medium text-foreground">Nenhum provedor LLM configurado</p>
                <p className="mt-1">
                  Clique em <strong>Novo provedor</strong> para cadastrar sua chave do Google Gemini
                  ou outro provedor compatível. Enquanto isso, apenas o modo determinístico (sem LLM)
                  está disponível.
                </p>
              </div>
            )}

            {providers.map((provider) => {
              const isTesting = testingProviderId === provider.id
              const isDiscovering = discoveringProviderId === provider.id
              const isConfirmingDelete = confirmDeleteId === provider.id
              const providerDiscovered =
                discoveredModels?.providerId === provider.id ? discoveredModels.data : null

              return (
                <article
                  key={provider.id}
                  className={`space-y-2 rounded-lg border p-3 ${
                    provider.isActive
                      ? 'border-emerald-400 bg-emerald-50/30'
                      : 'border-border bg-background'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5 font-semibold text-foreground">
                        <span>{provider.name}</span>
                        {provider.isActive && (
                          <span className="rounded border border-emerald-300 bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-950">
                            Ativo
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                        {provider.providerKind} • {provider.modelId}
                        {provider.baseUrl ? ` • ${provider.baseUrl}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1 text-[10px] font-medium">
                      <span className="inline-flex items-center gap-1 rounded border border-border bg-muted/40 px-1.5 py-0.5">
                        <ShieldCheck className="size-3 text-primary" aria-hidden="true" />
                        {provider.hasApiKey ? provider.apiKeyPreview ?? 'Protegida' : 'Sem chave'}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 ${
                          provider.supportsToolCalling === true
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                            : provider.supportsToolCalling === false
                              ? 'border-amber-300 bg-amber-50 text-amber-950'
                              : 'border-border bg-muted/40 text-muted-foreground'
                        }`}
                      >
                        Tool Calling:{' '}
                        {provider.supportsToolCalling === true
                          ? 'Sim'
                          : provider.supportsToolCalling === false
                            ? 'Não'
                            : 'Não testado'}
                      </span>
                    </div>
                  </div>

                  <p className="text-[10px] text-muted-foreground">
                    Último teste: {formatDateTime(provider.lastTestedAt)} (
                    {provider.lastTestStatus === 'passed'
                      ? 'aprovado'
                      : provider.lastTestStatus === 'failed'
                        ? 'falhou'
                        : 'pendente'}
                    )
                    {provider.lastResolvedModelId
                      ? ` • Modelo efetivo: ${provider.lastResolvedModelId}`
                      : ''}
                    {provider.lastTestError ? ` — ${provider.lastTestError}` : ''}
                  </p>

                  {providerDiscovered && (
                    <div className="space-y-1 rounded border border-border bg-muted/20 px-2 py-1.5 text-[10px]">
                      <p className="font-medium text-foreground">
                        {providerDiscovered.source === 'live_api'
                          ? `${providerDiscovered.models.length} modelos retornados pela API do provedor`
                          : 'Usando sugestões do catálogo local'}
                      </p>
                      <p className="text-muted-foreground">{providerDiscovered.billingNotice}</p>
                      {providerDiscovered.warning && (
                        <p className="text-amber-900">{providerDiscovered.warning}</p>
                      )}
                      {providerDiscovered.models.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {providerDiscovered.models.slice(0, 12).map((model) => {
                            const badge = LIFECYCLE_BADGE[model.lifecycle]
                            return (
                              <span
                                key={model.id}
                                className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[9px] text-foreground"
                              >
                                {model.id}
                                {badge && (
                                  <span className={`rounded border px-1 font-sans text-[8px] font-medium ${badge.className}`}>
                                    {badge.label}
                                  </span>
                                )}
                              </span>
                            )
                          })}
                          {providerDiscovered.models.length > 12 && (
                            <span className="px-1 py-0.5 text-[9px] text-muted-foreground">
                              +{providerDiscovered.models.length - 12} outros (clique em Editar para selecionar)
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {isConfirmingDelete ? (
                    <div className="flex items-center justify-between gap-2 rounded border border-red-200 bg-red-50 px-2 py-1.5 text-[11px]">
                      <span className="text-red-950">Remover esta configuração?</span>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirmDeleteId(null)}
                          className="h-6 px-2 text-[10px]"
                        >
                          Cancelar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            setConfirmDeleteId(null)
                            onDelete(provider.id)
                          }}
                          className="h-6 bg-destructive px-2 text-[10px] text-white hover:bg-destructive/90"
                        >
                          Confirmar
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-1">
                      {!provider.isActive && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => onActivate(provider.id)}
                          className="h-6 bg-primary px-2 text-[10px] text-primary-foreground hover:bg-primary/90"
                        >
                          Ativar
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isTesting}
                        onClick={() => onTest(provider.id)}
                        className="h-6 px-2 text-[10px]"
                      >
                        {isTesting ? (
                          <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <PlugZap className="size-3" aria-hidden="true" />
                        )}
                        Testar conexão
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isDiscovering}
                        onClick={() => onDiscoverModels(provider.id)}
                        className="h-6 px-2 text-[10px]"
                      >
                        {isDiscovering ? (
                          <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <ListChecks className="size-3" aria-hidden="true" />
                        )}
                        Listar modelos
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setFormError(null)
                          setForm({
                            mode: 'edit',
                            editingId: provider.id,
                            name: provider.name,
                            providerKind: provider.providerKind,
                            modelId: provider.modelId,
                            baseUrl: provider.baseUrl ?? '',
                            apiKey: '',
                            clearApiKey: false,
                            timeoutMs: String(provider.timeoutMs),
                            maxOutputTokens: String(provider.maxOutputTokens),
                            isActive: provider.isActive,
                          })
                        }}
                        className="h-6 px-2 text-[10px]"
                      >
                        <Pencil className="size-3" aria-hidden="true" />
                        Editar
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => setConfirmDeleteId(provider.id)}
                        aria-label={`Excluir provedor ${provider.name}`}
                        className="ml-auto text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  )}
                </article>
              )
            })}
          </section>
        </div>
      </div>
    </div>
  )
}
