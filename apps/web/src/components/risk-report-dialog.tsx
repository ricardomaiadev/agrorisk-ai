import {
  AlertTriangle,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  X,
} from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import type { AreaOrigin } from '@/types/area'
import type { RiskAnalysisRecord, RiskReportFormat } from '@/types/report'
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

const COVERAGE_LABEL: Record<'full' | 'partial' | 'outside_coverage', string> = {
  full: 'Completa',
  partial: 'Parcial',
  outside_coverage: 'Fora de cobertura',
}

const EDITION_STATUS_LABEL: Record<'published' | 'verified' | 'failed', string> = {
  published: 'Publicada',
  verified: 'Verificada',
  failed: 'Falha',
}

const ORIGIN_LABEL: Record<AreaOrigin, string> = {
  drawn: 'Desenhada manualmente',
  imported: 'Importada (GeoJSON)',
  car_official: 'CAR oficial',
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

type RiskReportDialogProps = {
  open: boolean
  analysis: RiskAnalysisRecord | null
  downloadingFormat: RiskReportFormat | null
  downloadError: string | null
  onClose: () => void
  onDownload: (format: RiskReportFormat) => void
}

export function RiskReportDialog({
  open,
  analysis,
  downloadingFormat,
  downloadError,
  onClose,
  onDownload,
}: RiskReportDialogProps) {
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

  if (!open || !analysis) return null

  const shortId = analysis.id.slice(0, 8)
  const attributions = Array.from(new Set(analysis.layers.map((layer) => layer.attribution)))

  return (
    <div
      className="risk-report-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="risk-report-dialog-title"
        className="risk-report-printable flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl"
      >
        <header className="print-hidden flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-[#eef3ea] px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
              <FileText className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="risk-report-dialog-title"
                className="truncate text-sm font-semibold text-foreground sm:text-base"
              >
                Dossiê Técnico de Risco • #{shortId}
              </h2>
              <p className="truncate text-[11px] text-muted-foreground">
                Exportação estruturada e impressão/PDF diretamente do snapshot persistido
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={downloadingFormat !== null}
              onClick={() => onDownload('json')}
              className="h-8 text-xs"
            >
              {downloadingFormat === 'json' ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FileJson className="size-3.5" aria-hidden="true" />
              )}
              JSON
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={downloadingFormat !== null}
              onClick={() => onDownload('csv')}
              className="h-8 text-xs"
            >
              {downloadingFormat === 'csv' ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FileSpreadsheet className="size-3.5" aria-hidden="true" />
              )}
              CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={downloadingFormat !== null}
              onClick={() => onDownload('md')}
              className="h-8 text-xs"
            >
              {downloadingFormat === 'md' ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="size-3.5" aria-hidden="true" />
              )}
              MD
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => window.print()}
              className="h-8 bg-primary text-xs text-primary-foreground hover:bg-primary/90"
            >
              <Printer className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Imprimir / PDF</span>
              <span className="sm:hidden">PDF</span>
            </Button>
            <Button
              ref={closeButtonRef}
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              aria-label="Fechar relatório"
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </header>

        <div className="risk-report-body min-h-0 flex-1 space-y-5 overflow-y-auto p-4 text-xs sm:p-6">
          {downloadError && (
            <div
              role="alert"
              className="print-hidden rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-red-950"
            >
              {downloadError}
            </div>
          )}

          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
            <div>
              <p className="text-[11px] font-semibold tracking-wider text-primary uppercase">
                AgroRisk AI • Relatório Determinístico de Risco Socioambiental
              </p>
              <h3 className="mt-1 text-lg font-bold text-foreground">
                {analysis.target.areaName ?? 'Geometria avulsa (ad-hoc)'}
              </h3>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Snapshot <code>{analysis.id}</code> • Metodologia v{analysis.methodologyVersion} •
                Executado em {formatDateTime(analysis.analyzedAt)}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-right tabular-nums">
              <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                Score
              </p>
              <p className="text-2xl font-bold text-foreground">
                {analysis.summary.score !== null ? `${analysis.summary.score}/100` : '—'}
              </p>
              <p className="text-[11px] font-medium text-muted-foreground">
                {SEVERITY_LABEL[analysis.summary.severity]} •{' '}
                {COMPLETENESS_LABEL[analysis.summary.completeness]}
              </p>
            </div>
          </div>

          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-muted/15 p-3">
              <h4 className="mb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Identificação do Alvo
              </h4>
              <dl className="space-y-1 text-[11px]">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Origem</dt>
                  <dd className="font-medium text-foreground">
                    {analysis.target.origin
                      ? ORIGIN_LABEL[analysis.target.origin]
                      : 'Geometria enviada'}
                  </dd>
                </div>
                {analysis.target.carCode && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Código CAR</dt>
                    <dd className="font-mono text-[10px] font-medium text-foreground">
                      {analysis.target.carCode}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Área total</dt>
                  <dd className="font-medium tabular-nums text-foreground">
                    {areaHaFormat.format(analysis.target.areaHa)} ha
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Bounding Box (EPSG:4326)</dt>
                  <dd className="text-right font-mono text-[10px] text-foreground">
                    {analysis.target.bbox.map((v) => v.toFixed(4)).join(', ')}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Hash geométrico (SHA-256)</dt>
                  <dd className="font-mono text-[10px] text-foreground">
                    {analysis.geometryHash.slice(0, 16)}…
                  </dd>
                </div>
              </dl>
            </div>

            <div className="rounded-lg border border-border bg-muted/15 p-3">
              <h4 className="mb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Resumo Executivo
              </h4>
              <p className="font-medium text-foreground">{analysis.summary.headline}</p>
              <dl className="mt-2 grid grid-cols-2 gap-2 text-[11px] tabular-nums">
                <div>
                  <dt className="text-muted-foreground">Área líquida afetada</dt>
                  <dd className="font-semibold text-rose-800">
                    {areaHaFormat.format(analysis.summary.totalAffectedAreaHa)} ha (
                    {pctFormat.format(analysis.summary.totalAffectedPct)}%)
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Camadas avaliadas</dt>
                  <dd className="font-medium text-foreground">
                    {analysis.summary.evaluatedLayerCount}/{analysis.summary.requestedLayerCount}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Evidências recortadas</dt>
                  <dd className="font-medium text-foreground">
                    {analysis.summary.totalEvidenceCount}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Edições vinculadas</dt>
                  <dd className="font-medium text-foreground">
                    {analysis.datasetEditions.length}
                  </dd>
                </div>
              </dl>
            </div>
          </section>

          {analysis.summary.confidenceNote && (
            <div
              role="alert"
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-[11px] text-amber-950"
            >
              <p className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span>{analysis.summary.confidenceNote}</span>
              </p>
            </div>
          )}

          {analysis.scoreBreakdown.length > 0 && (
            <section className="space-y-2">
              <h4 className="text-xs font-semibold text-foreground">Composição do Score</h4>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead className="bg-muted/50 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Fator</th>
                      <th className="px-3 py-2 font-semibold">Fundamentação</th>
                      <th className="px-3 py-2 text-right font-semibold">Pontos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {analysis.scoreBreakdown.map((factor) => (
                      <tr key={`${factor.code}:${factor.layerId ?? 'composite'}`}>
                        <td className="px-3 py-2 font-medium text-foreground">{factor.label}</td>
                        <td className="px-3 py-2 text-muted-foreground">{factor.rationale}</td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums text-rose-800">
                          +{factor.points}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="space-y-2">
            <h4 className="text-xs font-semibold text-foreground">Resultados por Camada Oficial</h4>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full border-collapse text-left text-[11px]">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Camada</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                    <th className="px-3 py-2 font-semibold">Cobertura</th>
                    <th className="px-3 py-2 text-right font-semibold">Interseções</th>
                    <th className="px-3 py-2 text-right font-semibold">Sobreposição</th>
                    <th className="px-3 py-2 text-right font-semibold">Pts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {analysis.layers.map((layer) => (
                    <tr key={layer.layerId}>
                      <td className="px-3 py-2">
                        <p className="font-medium text-foreground">{layer.layerName}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {layer.agency} • Coleta: {formatDateTime(layer.fetchedAt)}
                        </p>
                        {layer.message && (
                          <p className="mt-0.5 text-[10px] text-amber-900">{layer.message}</p>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {LAYER_STATUS_LABEL[layer.status]}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {COVERAGE_LABEL[layer.coverageStatus]}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {layer.intersectedFeatureCount}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                        {areaHaFormat.format(layer.overlapAreaHa)} ha (
                        {pctFormat.format(layer.overlapPct)}%)
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">
                        {layer.points > 0 ? `+${layer.points}` : '0'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-2">
            <h4 className="text-xs font-semibold text-foreground">
              Evidências Geográficas Recortadas ({analysis.evidences.features.length})
            </h4>
            {analysis.evidences.features.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border px-3 py-3 text-[11px] text-muted-foreground">
                {analysis.summary.completeness === 'complete'
                  ? 'Nenhuma sobreposição detectada nas camadas oficiais avaliadas com cobertura completa.'
                  : 'Nenhuma evidência recortada retornada. Como a análise não possui cobertura completa, isto não comprova ausência de ocorrências.'}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead className="bg-muted/50 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Camada</th>
                      <th className="px-3 py-2 font-semibold">Evidência</th>
                      <th className="px-3 py-2 font-semibold">Situação / Data</th>
                      <th className="px-3 py-2 text-right font-semibold">Área recortada</th>
                      <th className="px-3 py-2 text-right font-semibold">% AOI</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {analysis.evidences.features.map((feature) => (
                      <tr key={feature.properties.evidenceId}>
                        <td className="px-3 py-2 whitespace-nowrap font-medium text-foreground">
                          {feature.properties.layerShortName}
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-medium text-foreground">{feature.properties.title}</p>
                          <p className="font-mono text-[10px] text-muted-foreground">
                            {feature.properties.featureKey}
                          </p>
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">
                          <p>{feature.properties.status ?? '—'}</p>
                          {feature.properties.referenceDate && (
                            <p className="text-[10px]">{feature.properties.referenceDate}</p>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                          {areaHaFormat.format(feature.properties.overlapAreaHa)} ha
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                          {pctFormat.format(feature.properties.overlapPct)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h4 className="text-xs font-semibold text-foreground">
              Linhagem e Edições de Dados Vinculadas ({analysis.datasetEditions.length})
            </h4>
            {analysis.datasetEditions.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border px-3 py-2.5 text-[11px] text-muted-foreground">
                Nenhuma edição de referência ou fonte WFS correspondente estava registrada no catálogo
                de linhagem no momento desta execução.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead className="bg-muted/50 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Fonte</th>
                      <th className="px-3 py-2 font-semibold">Escopo / Edição</th>
                      <th className="px-3 py-2 font-semibold">Modo</th>
                      <th className="px-3 py-2 font-semibold">Status</th>
                      <th className="px-3 py-2 font-semibold">Atualização</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {analysis.datasetEditions.map((edition) => (
                      <tr key={edition.id}>
                        <td className="px-3 py-2">
                          <p className="font-medium text-foreground">{edition.sourceName}</p>
                          <p className="font-mono text-[10px] text-muted-foreground">
                            {edition.datasetKey}
                            {edition.sourceChecksum
                              ? ` • sha256:${edition.sourceChecksum.slice(0, 12)}`
                              : ''}
                          </p>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {edition.scopeKey} / {edition.edition}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {edition.accessMode === 'postgis_reference'
                            ? 'PostGIS ref.'
                            : 'WFS sob demanda'}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {EDITION_STATUS_LABEL[edition.status]}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                          {formatDateTime(edition.updatedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <footer className="space-y-1.5 border-t border-border pt-3 text-[10px] leading-snug text-muted-foreground">
            <p>
              <strong>Transparência e LGPD:</strong> Operações espaciais determinísticas realizadas
              em PostGIS (<code>EPSG:4674</code> → GeoJSON <code>EPSG:4326</code>) com união espacial
              anti-dupla-contagem. Ausência de ocorrências em fontes parciais, indisponíveis ou fora
              de cobertura não comprova regularidade ambiental. Os atributos das fontes públicas WFS
              são sanitizados contra dados pessoais (CPF/CNPJ e nomes de titulares); o nome da área
              de interesse informado pelo usuário e eventual código CAR permanecem visíveis para
              rastreabilidade e devem ser revisados antes de compartilhamento externo.
            </p>
            {attributions.length > 0 && (
              <p>
                <strong>Atribuições oficiais:</strong> {attributions.join(' • ')}
              </p>
            )}
          </footer>
        </div>
      </div>
    </div>
  )
}
