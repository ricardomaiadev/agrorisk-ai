import {
  AlertTriangle,
  CheckCircle2,
  Database,
  History,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import type {
  DataQualityResponse,
  DatasetEditionItem,
  DatasetEditionStatus,
  DatasetRunItem,
} from '@/types/dataset'

const EDITION_STATUS_CONFIG: Record<
  DatasetEditionStatus,
  { label: string; className: string }
> = {
  published: {
    label: 'Publicada',
    className: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  },
  verified: {
    label: 'Verificada',
    className: 'border-sky-300 bg-sky-50 text-sky-900',
  },
  failed: {
    label: 'Falha',
    className: 'border-red-300 bg-red-50 text-red-900',
  },
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

type DatasetsDialogProps = {
  open: boolean
  loading: boolean
  errorMessage: string | null
  editions: DatasetEditionItem[]
  runs: DatasetRunItem[]
  quality: DataQualityResponse | null
  onClose: () => void
  onRefresh: () => void
}

export function DatasetsDialog({
  open,
  loading,
  errorMessage,
  editions,
  runs,
  quality,
  onClose,
  onRefresh,
}: DatasetsDialogProps) {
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
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      previousFocusRef.current?.focus()
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="datasets-dialog-title"
        className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-[#eef3ea] px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Database className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="datasets-dialog-title"
                className="truncate text-sm font-semibold text-foreground sm:text-base"
              >
                Dados, Linhagem e Qualidade
              </h2>
              <p className="truncate text-[11px] text-muted-foreground">
                Edições publicadas, fontes WFS verificadas e integridade PostGIS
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
              aria-label="Atualizar linhagem e qualidade"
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
              aria-label="Fechar painel de linhagem"
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs sm:p-5">
          {errorMessage && (
            <div
              role="alert"
              className="rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-red-950"
            >
              <p className="flex items-start gap-1.5 font-semibold">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-700" aria-hidden="true" />
                <span>Não foi possível carregar os metadados</span>
              </p>
              <p className="mt-1 opacity-90">{errorMessage}</p>
            </div>
          )}

          {loading && !quality && editions.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
              <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
              <span>Consultando linhagem e integridade PostGIS...</span>
            </div>
          ) : (
            <>
              <section aria-label="Integridade PostGIS" className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
                    Integridade PostGIS
                  </h3>
                  {quality && (
                    <span
                      className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                        quality.status === 'healthy'
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                          : 'border-amber-300 bg-amber-50 text-amber-950'
                      }`}
                    >
                      {quality.status === 'healthy' ? 'Saudável' : 'Degradado'} •{' '}
                      {quality.passedChecks}/{quality.totalChecks}
                      {errorMessage ? ' (anterior)' : ''}
                    </span>
                  )}
                </div>

                {quality && (
                  <p className="text-[10px] text-muted-foreground">
                    Verificado em {formatDateTime(quality.checkedAt)}
                  </p>
                )}

                {quality ? (
                  <ul className="space-y-1.5">
                    {quality.checks.map((check) => {
                      const passed = check.status === 'pass'
                      const Icon = passed ? CheckCircle2 : XCircle
                      return (
                        <li
                          key={check.code}
                          className={`rounded-md border px-2.5 py-2 ${
                            passed
                              ? 'border-emerald-200 bg-emerald-50/50'
                              : 'border-red-300 bg-red-50/60'
                          }`}
                        >
                          <div className="flex items-start gap-2">
                            <Icon
                              className={`mt-0.5 size-3.5 shrink-0 ${
                                passed ? 'text-emerald-700' : 'text-red-700'
                              }`}
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <p className="font-medium text-foreground">{check.label}</p>
                              <p className="mt-0.5 text-[11px] text-muted-foreground">
                                {check.message}
                              </p>
                            </div>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="rounded-md border border-dashed border-border p-3 text-muted-foreground">
                    Nenhum relatório de integridade disponível.
                  </p>
                )}
              </section>

              <section aria-label="Edições e fontes registradas" className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Database className="size-4 text-primary" aria-hidden="true" />
                  Edições e fontes ({editions.length})
                </h3>
                {editions.length > 0 ? (
                  <ul className="space-y-2">
                    {editions.map((edition) => {
                      const badge = EDITION_STATUS_CONFIG[edition.status]
                      return (
                        <li
                          key={edition.id}
                          className="rounded-lg border border-border bg-background p-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-semibold text-foreground">{edition.sourceName}</p>
                              <p className="text-[11px] text-muted-foreground">
                                {edition.datasetKey} • {edition.scopeKey} • edição {edition.edition}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] text-muted-foreground tabular-nums">
                            <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground">
                              {edition.accessMode === 'postgis_reference'
                                ? 'PostGIS referência'
                                : 'WFS sob demanda'}
                            </span>
                            <span className="rounded bg-muted px-1.5 py-0.5">
                              EPSG:{edition.srid}
                            </span>
                            <span className="rounded bg-muted px-1.5 py-0.5">
                              {edition.validatedFeatureCount} feição(ões) validada(s)
                            </span>
                            {edition.sourceChecksum && (
                              <span
                                className="rounded bg-muted px-1.5 py-0.5 font-mono"
                                title={`SHA-256: ${edition.sourceChecksum}`}
                              >
                                sha256:{edition.sourceChecksum.slice(0, 12)}
                              </span>
                            )}
                            <span className="rounded bg-muted px-1.5 py-0.5">
                              {formatDateTime(edition.collectedAt)}
                            </span>
                          </div>
                          {edition.license && (
                            <p className="mt-1.5 text-[10px] text-muted-foreground">
                              Licença: {edition.license}
                            </p>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="rounded-md border border-dashed border-border p-3 text-muted-foreground">
                    Nenhuma edição registrada em geo.dataset_editions.
                  </p>
                )}
              </section>

              <section aria-label="Execuções recentes de pipelines" className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <History className="size-4 text-primary" aria-hidden="true" />
                  Execuções recentes ({runs.length})
                </h3>
                {runs.length > 0 ? (
                  <ul className="space-y-1.5">
                    {runs.map((run) => {
                      const ok = run.status === 'succeeded'
                      return (
                        <li
                          key={run.id}
                          className="rounded-md border border-border bg-muted/20 px-2.5 py-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium text-foreground">
                              {run.pipelineName} • {run.datasetKey} ({run.scopeKey}/{run.edition})
                            </span>
                            <div className="flex items-center gap-1">
                              {run.dryRun && (
                                <span className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] text-slate-700">
                                  dry-run
                                </span>
                              )}
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                  ok
                                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                                    : 'border-red-300 bg-red-50 text-red-900'
                                }`}
                              >
                                {ok ? 'Sucesso' : 'Falha'}
                              </span>
                            </div>
                          </div>
                          <p className="mt-1 text-[10px] text-muted-foreground tabular-nums">
                            {formatDateTime(run.startedAt)} • alteradas: {run.rowsChanged} •
                            validadas: {run.validatedFeatureCount}
                          </p>
                          {run.errorMessage && (
                            <p className="mt-1 text-[11px] text-red-800">{run.errorMessage}</p>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="rounded-md border border-dashed border-border p-3 text-muted-foreground">
                    Nenhuma execução de pipeline registrada ainda.
                  </p>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
