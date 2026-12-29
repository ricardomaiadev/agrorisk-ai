import {
  AlertTriangle,
  ArrowLeftRight,
  GitCompareArrows,
  Loader2,
  X,
} from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import type { RiskComparisonResponse } from '@/types/report'
import type { RiskCompleteness, RiskLayerStatus, RiskSeverity } from '@/types/risk'

const areaHaFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const pctFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 2,
})

const SEVERITY_LABEL: Record<RiskSeverity, string> = {
  none: 'Sem restrições',
  low: 'Baixo',
  medium: 'Moderado',
  high: 'Alto',
  critical: 'Crítico',
  inconclusive: 'Inconclusivo',
}

const COMPLETENESS_LABEL: Record<RiskCompleteness, string> = {
  complete: 'Completa',
  partial: 'Parcial',
  insufficient: 'Insuficiente',
}

const LAYER_STATUS_LABEL: Record<RiskLayerStatus, string> = {
  evaluated: 'Avaliada',
  unavailable: 'Indisponível',
  outside_coverage: 'Fora de cobertura',
  bbox_too_large: 'Recorte amplo',
}

const EDITION_CHANGE_LABEL: Record<'added' | 'removed' | 'updated', string> = {
  added: 'Adicionada',
  removed: 'Removida',
  updated: 'Atualizada',
}

function formatDateTime(iso: string): string {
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

function formatSignedNumber(value: number | null, suffix = '', formatter?: (n: number) => string): string {
  if (value === null) return '—'
  const sign = value > 0 ? '+' : ''
  const formatted = formatter ? formatter(value) : String(value)
  return `${sign}${formatted}${suffix}`
}

type RiskCompareDialogProps = {
  open: boolean
  loading: boolean
  errorMessage: string | null
  comparison: RiskComparisonResponse | null
  onClose: () => void
  onSwap: () => void
}

export function RiskCompareDialog({
  open,
  loading,
  errorMessage,
  comparison,
  onClose,
  onSwap,
}: RiskCompareDialogProps) {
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
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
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
        aria-labelledby="risk-compare-dialog-title"
        className="flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-[#eef3ea] px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
              <GitCompareArrows className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="risk-compare-dialog-title"
                className="truncate text-sm font-semibold text-foreground sm:text-base"
              >
                Comparação Temporal de Análises
              </h2>
              <p className="truncate text-[11px] text-muted-foreground">
                Diferenças determinísticas de score, camadas, evidências e edições de dados
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || !comparison}
              onClick={onSwap}
              aria-label="Inverter base e alvo da comparação"
              className="h-8 text-xs"
            >
              <ArrowLeftRight className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Inverter (A ↔ B)</span>
            </Button>
            <Button
              ref={closeButtonRef}
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              aria-label="Fechar comparação de análises"
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs sm:p-5">
          {loading && (
            <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Calculando comparação determinística...
            </div>
          )}

          {errorMessage && !loading && (
            <div
              role="alert"
              className="rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-red-950"
            >
              {errorMessage}
            </div>
          )}

          {comparison && !loading && (
            <>
              {comparison.warnings.length > 0 && (
                <div
                  role="alert"
                  className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-[11px] text-amber-950"
                >
                  <p className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="size-3.5 text-amber-700" aria-hidden="true" />
                    Alertas de transparência ({comparison.warnings.length})
                  </p>
                  <ul className="list-disc space-y-0.5 pl-5">
                    {comparison.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}

              <section className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="rounded-lg border border-border bg-muted/20 p-3">
                  <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Base (A) • #{comparison.base.id.slice(0, 8)}
                  </p>
                  <p className="mt-0.5 font-semibold text-foreground">
                    {comparison.base.target.areaName ?? 'Geometria avulsa'}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {formatDateTime(comparison.base.analyzedAt)} • v{comparison.base.methodologyVersion}
                  </p>
                  <p className="mt-1.5 font-semibold tabular-nums text-foreground">
                    Score:{' '}
                    {comparison.base.summary.score !== null
                      ? `${comparison.base.summary.score}/100`
                      : '—'}{' '}
                    ({SEVERITY_LABEL[comparison.base.summary.severity]} •{' '}
                    {COMPLETENESS_LABEL[comparison.base.summary.completeness]})
                  </p>
                </div>

                <div className="rounded-lg border border-primary/40 bg-primary/5 p-3">
                  <p className="text-[10px] font-semibold tracking-wider text-primary uppercase">
                    Alvo (B) • #{comparison.target.id.slice(0, 8)}
                  </p>
                  <p className="mt-0.5 font-semibold text-foreground">
                    {comparison.target.target.areaName ?? 'Geometria avulsa'}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {formatDateTime(comparison.target.analyzedAt)} • v
                    {comparison.target.methodologyVersion}
                  </p>
                  <p className="mt-1.5 font-semibold tabular-nums text-foreground">
                    Score:{' '}
                    {comparison.target.summary.score !== null
                      ? `${comparison.target.summary.score}/100`
                      : '—'}{' '}
                    ({SEVERITY_LABEL[comparison.target.summary.severity]} •{' '}
                    {COMPLETENESS_LABEL[comparison.target.summary.completeness]})
                  </p>
                </div>
              </section>

              <div className="flex flex-wrap gap-1.5 text-[10px] font-medium">
                {!comparison.sameArea && (
                  <span className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-950">
                    Áreas distintas
                  </span>
                )}
                {comparison.geometryChanged && (
                  <span className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-950">
                    Geometria alterada ({formatSignedNumber(comparison.areaDeltaHa, ' ha', (n) => areaHaFormat.format(n))})
                  </span>
                )}
                {comparison.methodologyChanged && (
                  <span className="rounded border border-sky-300 bg-sky-50 px-2 py-0.5 text-sky-900">
                    Metodologia alterada
                  </span>
                )}
                {comparison.layersChanged && (
                  <span className="rounded border border-sky-300 bg-sky-50 px-2 py-0.5 text-sky-900">
                    Conjunto de camadas alterado
                  </span>
                )}
                {comparison.sameArea &&
                  !comparison.geometryChanged &&
                  !comparison.methodologyChanged &&
                  !comparison.layersChanged && (
                    <span className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-emerald-900">
                      Mesma área, geometria, metodologia e camadas
                    </span>
                  )}
              </div>

              <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-lg border border-border bg-background p-2.5 tabular-nums">
                  <p className="text-[10px] text-muted-foreground">Δ Score</p>
                  <p className="mt-0.5 text-base font-bold text-foreground">
                    {formatSignedNumber(comparison.summaryDelta.scoreDelta, ' pts')}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-background p-2.5 tabular-nums">
                  <p className="text-[10px] text-muted-foreground">Δ Área líquida afetada</p>
                  <p className="mt-0.5 text-base font-bold text-foreground">
                    {formatSignedNumber(comparison.summaryDelta.totalAffectedAreaHaDelta, ' ha', (n) =>
                      areaHaFormat.format(n),
                    )}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-background p-2.5 tabular-nums">
                  <p className="text-[10px] text-muted-foreground">Δ % da AOI</p>
                  <p className="mt-0.5 text-base font-bold text-foreground">
                    {formatSignedNumber(comparison.summaryDelta.totalAffectedPctDelta, '%', (n) =>
                      pctFormat.format(n),
                    )}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-background p-2.5 tabular-nums">
                  <p className="text-[10px] text-muted-foreground">Δ Evidências</p>
                  <p className="mt-0.5 text-base font-bold text-foreground">
                    {formatSignedNumber(comparison.summaryDelta.totalEvidenceCountDelta)}
                  </p>
                </div>
              </section>

              <section className="space-y-2">
                <h3 className="text-xs font-semibold text-foreground">Variação por Camada</h3>
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full border-collapse text-left text-[11px]">
                    <thead className="bg-muted/50 text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Camada</th>
                        <th className="px-3 py-2 font-semibold">Status (A → B)</th>
                        <th className="px-3 py-2 text-right font-semibold">Área (A → B)</th>
                        <th className="px-3 py-2 text-right font-semibold">Δ Área</th>
                        <th className="px-3 py-2 text-right font-semibold">Δ Pts</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {comparison.layerDeltas.map((delta) => (
                        <tr key={delta.layerId}>
                          <td className="px-3 py-2 font-medium text-foreground">
                            {delta.shortName}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">
                            {delta.baseStatus ? LAYER_STATUS_LABEL[delta.baseStatus] : '—'} →{' '}
                            {delta.targetStatus ? LAYER_STATUS_LABEL[delta.targetStatus] : '—'}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                            {delta.baseOverlapAreaHa !== null
                              ? `${areaHaFormat.format(delta.baseOverlapAreaHa)} ha`
                              : '—'}{' '}
                            →{' '}
                            {delta.targetOverlapAreaHa !== null
                              ? `${areaHaFormat.format(delta.targetOverlapAreaHa)} ha`
                              : '—'}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap font-medium tabular-nums">
                            {formatSignedNumber(delta.overlapAreaHaDelta, ' ha', (n) =>
                              areaHaFormat.format(n),
                            )}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">
                            {formatSignedNumber(delta.pointsDelta)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="space-y-2">
                <h3 className="text-xs font-semibold text-foreground">
                  Diferenças de Evidências (
                  {comparison.evidenceDiff.added.length} adicionadas •{' '}
                  {comparison.evidenceDiff.removed.length} removidas •{' '}
                  {comparison.evidenceDiff.changed.length} alteradas •{' '}
                  {comparison.evidenceDiff.unchangedCount} inalteradas)
                </h3>

                {comparison.evidenceDiff.added.length === 0 &&
                comparison.evidenceDiff.removed.length === 0 &&
                comparison.evidenceDiff.changed.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border px-3 py-2.5 text-[11px] text-muted-foreground">
                    Nenhuma alteração de evidências detectada entre os dois snapshots (limiar de
                    área: 0,01 ha).
                  </p>
                ) : (
                  <div className="space-y-2">
                    {comparison.evidenceDiff.added.length > 0 && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-2.5">
                        <p className="mb-1 text-[11px] font-semibold text-rose-900">
                          Adicionadas ({comparison.evidenceDiff.added.length})
                        </p>
                        <ul className="space-y-1 text-[11px]">
                          {comparison.evidenceDiff.added.map((item) => (
                            <li key={item.evidenceId} className="flex justify-between gap-2">
                              <span className="truncate text-foreground">
                                {item.title}{' '}
                                <span className="text-[10px] text-muted-foreground">
                                  ({item.layerShortName})
                                </span>
                              </span>
                              <span className="shrink-0 font-semibold text-rose-900 tabular-nums">
                                +{areaHaFormat.format(item.overlapAreaHaDelta)} ha
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {comparison.evidenceDiff.removed.length > 0 && (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-2.5">
                        <p className="mb-1 text-[11px] font-semibold text-emerald-900">
                          Removidas ({comparison.evidenceDiff.removed.length})
                        </p>
                        <ul className="space-y-1 text-[11px]">
                          {comparison.evidenceDiff.removed.map((item) => (
                            <li key={item.evidenceId} className="flex justify-between gap-2">
                              <span className="truncate text-foreground">
                                {item.title}{' '}
                                <span className="text-[10px] text-muted-foreground">
                                  ({item.layerShortName})
                                </span>
                              </span>
                              <span className="shrink-0 font-semibold text-emerald-900 tabular-nums">
                                {areaHaFormat.format(item.overlapAreaHaDelta)} ha
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {comparison.evidenceDiff.changed.length > 0 && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-2.5">
                        <p className="mb-1 text-[11px] font-semibold text-amber-950">
                          Alteradas ({comparison.evidenceDiff.changed.length})
                        </p>
                        <ul className="space-y-1 text-[11px]">
                          {comparison.evidenceDiff.changed.map((item) => (
                            <li key={item.evidenceId} className="flex justify-between gap-2">
                              <span className="truncate text-foreground">
                                {item.title}{' '}
                                <span className="text-[10px] text-muted-foreground">
                                  ({item.layerShortName} • {item.changedFields.join(', ')})
                                </span>
                              </span>
                              <span className="shrink-0 font-semibold text-amber-950 tabular-nums">
                                {formatSignedNumber(item.overlapAreaHaDelta, ' ha', (n) =>
                                  areaHaFormat.format(n),
                                )}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {comparison.datasetEditionChanges.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold text-foreground">
                    Alterações em Edições de Dados ({comparison.datasetEditionChanges.length})
                  </h3>
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full border-collapse text-left text-[11px]">
                      <thead className="bg-muted/50 text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Dataset / Escopo</th>
                          <th className="px-3 py-2 font-semibold">Tipo</th>
                          <th className="px-3 py-2 font-semibold">Edição (A → B)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {comparison.datasetEditionChanges.map((change) => (
                          <tr key={`${change.datasetKey}:${change.scopeKey}`}>
                            <td className="px-3 py-2 font-mono text-[10px]">
                              {change.datasetKey} / {change.scopeKey}
                            </td>
                            <td className="px-3 py-2">
                              {EDITION_CHANGE_LABEL[change.changeType]}
                            </td>
                            <td className="px-3 py-2">
                              {change.baseEdition ?? '—'} → {change.targetEdition ?? '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
