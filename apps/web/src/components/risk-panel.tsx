import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  HelpCircle,
  Info,
  Loader2,
  Maximize2,
  Play,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { AreaFeature } from '@/types/area'
import type { LayerCatalogItem, LayerId } from '@/types/layer'
import type { BBox } from '@/types/municipality'
import type {
  RiskAnalysisResponse,
  RiskCompleteness,
  RiskEvidenceFeature,
  RiskLayerStatus,
  RiskSeverity,
} from '@/types/risk'

const areaHaFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const pctFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 2,
})

const SEVERITY_CONFIG: Record<
  RiskSeverity,
  { label: string; badgeClass: string; scoreClass: string }
> = {
  none: {
    label: 'Sem restrições',
    badgeClass: 'border-emerald-300 bg-emerald-100 text-emerald-950',
    scoreClass: 'text-emerald-700',
  },
  low: {
    label: 'Baixo',
    badgeClass: 'border-lime-300 bg-lime-100 text-lime-950',
    scoreClass: 'text-lime-700',
  },
  medium: {
    label: 'Moderado',
    badgeClass: 'border-amber-300 bg-amber-100 text-amber-950',
    scoreClass: 'text-amber-700',
  },
  high: {
    label: 'Alto',
    badgeClass: 'border-orange-300 bg-orange-100 text-orange-950',
    scoreClass: 'text-orange-700',
  },
  critical: {
    label: 'Crítico',
    badgeClass: 'border-red-300 bg-red-100 text-red-950',
    scoreClass: 'text-red-700',
  },
  inconclusive: {
    label: 'Inconclusivo',
    badgeClass: 'border-slate-300 bg-slate-100 text-slate-900',
    scoreClass: 'text-slate-600',
  },
}

const COMPLETENESS_CONFIG: Record<
  RiskCompleteness,
  { label: string; badgeClass: string }
> = {
  complete: {
    label: 'Cobertura completa',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  },
  partial: {
    label: 'Análise parcial',
    badgeClass: 'border-amber-300 bg-amber-50 text-amber-950',
  },
  insufficient: {
    label: 'Evidência insuficiente',
    badgeClass: 'border-red-300 bg-red-50 text-red-950',
  },
}

const LAYER_STATUS_LABELS: Record<RiskLayerStatus, string> = {
  evaluated: 'Avaliada',
  unavailable: 'Indisponível',
  outside_coverage: 'Fora de cobertura',
  bbox_too_large: 'Recorte amplo',
}

const ATTRIBUTE_LABELS: Record<string, string> = {
  cd_cnuc: 'Código CNUC',
  nome_uc: 'Unidade de Conservação',
  categoria: 'Categoria',
  grupo: 'Grupo',
  esfera: 'Esfera',
  uf: 'UF',
  municipio: 'Município',
  ha_total: 'Área declarada (ha)',
  cria_ano: 'Data de criação',
  org_gestor: 'Órgão gestor',
  numero_emb: 'Nº do embargo',
  numero_ai: 'Auto de infração',
  tipo_infra: 'Tipo de infração',
  cnuc: 'CNUC',
  data: 'Data do embargo',
  ano: 'Ano',
  julgamento: 'Situação / Julgamento',
  area: 'Área declarada',
  processo: 'Processo',
  gid: 'ID do alerta',
  classname: 'Classe do alerta',
  view_date: 'Data de detecção',
  publish_month: 'Mês de publicação',
  sensor: 'Sensor',
  satellite: 'Satélite',
  municipality: 'Município',
  mun_geocod: 'Código IBGE',
  uc: 'UC intersectada',
  areamunkm: 'Área no município (km²)',
  areauckm: 'Área em UC (km²)',
}

function formatAttributeValue(value: string | number | null): string {
  if (value === null || value === '') return '—'
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : areaHaFormat.format(value)
  }
  return value
}

function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

type RiskPanelProps = {
  savedAreas: AreaFeature[]
  catalog: LayerCatalogItem[]
  selectedAreaId: string
  onSelectedAreaIdChange: (areaId: string) => void
  selectedLayerIds: LayerId[]
  onToggleLayerId: (layerId: LayerId) => void
  onRunAnalysis: () => void
  isLoading: boolean
  errorMessage: string | null
  result: RiskAnalysisResponse | null
  selectedEvidenceId: string | null
  onSelectEvidence: (evidence: RiskEvidenceFeature) => void
  onClearSelectedEvidence: () => void
  onFocusBounds: (bbox: BBox) => void
}

export function RiskPanel({
  savedAreas,
  catalog,
  selectedAreaId,
  onSelectedAreaIdChange,
  selectedLayerIds,
  onToggleLayerId,
  onRunAnalysis,
  isLoading,
  errorMessage,
  result,
  selectedEvidenceId,
  onSelectEvidence,
  onClearSelectedEvidence,
  onFocusBounds,
}: RiskPanelProps) {
  const [visibleEvidences, setVisibleEvidences] = useState(30)
  const evidenceCardRef = useRef<HTMLElement>(null)

  const selectedEvidence = result?.evidences.features.find(
    (feature) => feature.properties.evidenceId === selectedEvidenceId,
  ) ?? null

  const canRun =
    Boolean(selectedAreaId) && selectedLayerIds.length > 0 && !isLoading

  return (
    <div aria-label="Painel do motor de análise de riscos" className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-3 border-b border-border p-4">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-foreground">
            Análise de Riscos
          </h2>
          <p className="text-xs text-muted-foreground">
            Cruzamento espacial determinístico (v1.0.0) com evidências recortadas e sem dupla contagem.
          </p>
        </div>

        <div className="space-y-2.5 rounded-lg border border-border bg-muted/25 p-2.5">
          <div className="space-y-1">
            <label htmlFor="risk-aoi-select" className="text-[11px] font-medium text-foreground">
              Imóvel ou área de interesse
            </label>
            <select
              id="risk-aoi-select"
              value={selectedAreaId}
              onChange={(event) => onSelectedAreaIdChange(event.target.value)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <option value="">
                {savedAreas.length === 0
                  ? 'Nenhuma área salva disponível'
                  : 'Selecione uma área salva...'}
              </option>
              {savedAreas.map((area) => (
                <option key={area.properties.id} value={area.properties.id}>
                  {area.properties.name} ({areaHaFormat.format(area.properties.areaHa)} ha)
                </option>
              ))}
            </select>
          </div>

          <fieldset className="space-y-1">
            <legend className="text-[11px] font-medium text-foreground">
              Camadas incluídas ({selectedLayerIds.length}/{catalog.length || 3})
            </legend>
            <div className="space-y-1">
              {catalog.map((layer) => {
                const checked = selectedLayerIds.includes(layer.id)
                return (
                  <label
                    key={layer.id}
                    className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-xs hover:bg-muted/60"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggleLayerId(layer.id)}
                      className="size-3.5 accent-primary"
                    />
                    <span
                      aria-hidden="true"
                      className="inline-block size-2.5 shrink-0 rounded-xs border"
                      style={{
                        backgroundColor: layer.style.fillColor,
                        borderColor: layer.style.lineColor,
                      }}
                    />
                    <span className="truncate text-foreground">{layer.shortName}</span>
                  </label>
                )
              })}
            </div>
            {selectedLayerIds.length === 0 && (
              <p className="text-[11px] text-destructive">
                Selecione ao menos uma camada oficial.
              </p>
            )}
          </fieldset>

          <Button
            type="button"
            size="sm"
            disabled={!canRun}
            onClick={() => {
              setVisibleEvidences(30)
              onRunAnalysis()
            }}
            className="h-8 w-full bg-primary text-xs text-primary-foreground hover:bg-primary/90"
          >
            {isLoading ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="size-3.5" aria-hidden="true" />
            )}
            {isLoading ? 'Executando cruzamento...' : 'Executar análise de risco'}
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {errorMessage && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-950"
          >
            <p className="flex items-start gap-1.5 font-semibold">
              <CloudOff className="mt-0.5 size-3.5 shrink-0 text-red-700" aria-hidden="true" />
              <span>Falha ao executar análise</span>
            </p>
            <p className="mt-1 opacity-90">{errorMessage}</p>
          </div>
        )}

        {!result && !isLoading && !errorMessage && (
          <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
            <ShieldCheck className="mx-auto mb-2 size-6 text-primary/60" aria-hidden="true" />
            <p className="font-medium text-foreground">Nenhuma análise executada</p>
            <p className="mt-1 leading-snug">
              Selecione um imóvel salvo (ou clique em &ldquo;Risco&rdquo; na aba Áreas) para cruzar com as camadas oficiais.
            </p>
          </div>
        )}

        {selectedEvidence && (
          <article
            ref={evidenceCardRef}
            aria-label="Detalhes da evidência geográfica"
            className="rounded-lg border border-rose-300 bg-rose-50/70 p-3 text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold tracking-wider text-rose-800 uppercase">
                  Evidência • {selectedEvidence.properties.layerShortName}
                </p>
                <h3 className="mt-0.5 leading-snug font-semibold text-foreground">
                  {selectedEvidence.properties.title}
                </h3>
                {selectedEvidence.properties.subtitle && (
                  <p className="mt-0.5 text-muted-foreground">
                    {selectedEvidence.properties.subtitle}
                  </p>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={onClearSelectedEvidence}
                aria-label="Fechar detalhes da evidência"
              >
                <X className="size-3.5" aria-hidden="true" />
              </Button>
            </div>

            <dl className="mt-2 grid grid-cols-2 gap-2 border-t border-rose-200 pt-2 tabular-nums">
              <div>
                <dt className="text-[10px] text-muted-foreground">Interseção líquida</dt>
                <dd className="font-semibold text-rose-900">
                  {areaHaFormat.format(selectedEvidence.properties.overlapAreaHa)} ha (
                  {pctFormat.format(selectedEvidence.properties.overlapPct)}%)
                </dd>
              </div>
              <div>
                <dt className="text-[10px] text-muted-foreground">Área total da feição</dt>
                <dd className="font-medium text-foreground">
                  {areaHaFormat.format(selectedEvidence.properties.featureAreaHa)} ha
                </dd>
              </div>
              {selectedEvidence.properties.referenceDate && (
                <div>
                  <dt className="text-[10px] text-muted-foreground">Data de referência</dt>
                  <dd className="text-foreground">{selectedEvidence.properties.referenceDate}</dd>
                </div>
              )}
              <div className="flex items-end justify-end">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 border-rose-300 bg-white text-[11px] text-rose-900"
                  onClick={() => onFocusBounds(selectedEvidence.bbox)}
                >
                  <Maximize2 className="size-3" aria-hidden="true" />
                  Focar
                </Button>
              </div>
            </dl>

            {Object.keys(selectedEvidence.properties.attributes).length > 0 && (
              <details className="mt-2 border-t border-rose-200 pt-2">
                <summary className="cursor-pointer font-medium text-rose-900 hover:underline">
                  Atributos oficiais
                </summary>
                <dl className="mt-1.5 space-y-1 text-[11px]">
                  {Object.entries(selectedEvidence.properties.attributes).map(([key, value]) => (
                    <div key={key} className="flex justify-between gap-2">
                      <dt className="shrink-0 text-muted-foreground">
                        {ATTRIBUTE_LABELS[key] ?? key}
                      </dt>
                      <dd className="text-right break-words text-foreground">
                        {formatAttributeValue(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
          </article>
        )}

        {result && (
          <>
            <section
              aria-label="Resumo da análise de risco"
              className="space-y-2.5 rounded-lg border border-border bg-background p-3 shadow-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Score determinístico • v{result.methodologyVersion}
                  </p>
                  <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
                    <span
                      className={`text-3xl font-bold tracking-tight ${SEVERITY_CONFIG[result.summary.severity].scoreClass}`}
                    >
                      {result.summary.score !== null ? result.summary.score : '—'}
                    </span>
                    <span className="text-xs text-muted-foreground">/ 100</span>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span
                    className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${SEVERITY_CONFIG[result.summary.severity].badgeClass}`}
                  >
                    {SEVERITY_CONFIG[result.summary.severity].label}
                  </span>
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${COMPLETENESS_CONFIG[result.summary.completeness].badgeClass}`}
                  >
                    {COMPLETENESS_CONFIG[result.summary.completeness].label}
                  </span>
                </div>
              </div>

              <p className="text-xs leading-snug font-medium text-foreground">
                {result.summary.headline}
              </p>

              {result.summary.confidenceNote && (
                <div
                  role="alert"
                  className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-950"
                >
                  <p className="flex items-start gap-1.5">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                    <span className="leading-snug">{result.summary.confidenceNote}</span>
                  </p>
                </div>
              )}

              <dl className="grid grid-cols-2 gap-2 border-t border-border/70 pt-2 text-[11px] tabular-nums">
                <div>
                  <dt className="text-muted-foreground">Área analisada</dt>
                  <dd className="font-semibold text-foreground">
                    {areaHaFormat.format(result.target.areaHa)} ha
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Área líquida afetada</dt>
                  <dd className="font-semibold text-rose-800">
                    {areaHaFormat.format(result.summary.totalAffectedAreaHa)} ha (
                    {pctFormat.format(result.summary.totalAffectedPct)}%)
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Camadas avaliadas</dt>
                  <dd className="font-medium text-foreground">
                    {result.summary.evaluatedLayerCount} de {result.summary.requestedLayerCount}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Evidências recortadas</dt>
                  <dd className="font-medium text-foreground">
                    {result.summary.totalEvidenceCount}
                  </dd>
                </div>
              </dl>

              <p className="text-[10px] text-muted-foreground">
                União espacial sem dupla contagem • {formatDateTime(result.analyzedAt)}
              </p>
            </section>

            {result.scoreBreakdown.length > 0 && (
              <section
                aria-label="Composição auditável do score"
                className="space-y-1.5 rounded-lg border border-border bg-background p-3 text-xs"
              >
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Info className="size-3.5 text-primary" aria-hidden="true" />
                  Composição do score
                </h3>
                <ul className="space-y-1.5">
                  {result.scoreBreakdown.map((factor) => (
                    <li
                      key={`${factor.code}:${factor.layerId ?? 'composite'}`}
                      className="rounded border border-border/70 bg-muted/20 px-2 py-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-foreground">{factor.label}</span>
                        <span className="shrink-0 font-semibold text-rose-800 tabular-nums">
                          +{factor.points} pts
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                        {factor.rationale}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section
              aria-label="Resultados por camada"
              className="space-y-2 rounded-lg border border-border bg-background p-3 text-xs"
            >
              <h3 className="font-semibold text-foreground">Camadas avaliadas</h3>
              <ul className="space-y-2">
                {result.layers.map((layer) => {
                  const statusTone =
                    layer.status === 'evaluated'
                      ? layer.intersectedFeatureCount > 0
                        ? 'border-rose-200 bg-rose-50/40'
                        : 'border-emerald-200 bg-emerald-50/40'
                      : layer.status === 'unavailable'
                        ? 'border-red-200 bg-red-50/60'
                        : 'border-amber-200 bg-amber-50/60'
                  const StatusIcon =
                    layer.status === 'evaluated'
                      ? layer.intersectedFeatureCount > 0
                        ? ShieldAlert
                        : CheckCircle2
                      : layer.status === 'unavailable'
                        ? CloudOff
                        : HelpCircle

                  return (
                    <li key={layer.layerId} className={`rounded-md border p-2 ${statusTone}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 font-semibold text-foreground">
                            <StatusIcon className="size-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">{layer.shortName}</span>
                          </p>
                          <p className="text-[10px] text-muted-foreground">{layer.agency}</p>
                        </div>
                        <span className="shrink-0 rounded bg-white/80 px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                          {LAYER_STATUS_LABELS[layer.status]}
                        </span>
                      </div>

                      {layer.status === 'evaluated' && (
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
                          <span>
                            <strong>{layer.intersectedFeatureCount}</strong>{' '}
                            {layer.intersectedFeatureCount === 1 ? 'interseção' : 'interseções'}
                            {layer.overlapAreaHa > 0
                              ? ` • ${areaHaFormat.format(layer.overlapAreaHa)} ha (${pctFormat.format(layer.overlapPct)}%)`
                              : ''}
                          </span>
                          <span className="font-semibold text-foreground">
                            {layer.points > 0 ? `+${layer.points} pts` : '0 pts'}
                          </span>
                        </div>
                      )}

                      {(layer.truncated || layer.invalidGeometriesSkipped > 0 || layer.message) && (
                        <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
                          {layer.message
                            ? layer.message
                            : [
                                layer.truncated
                                  ? `Limite atingido (${layer.fetchedFeatureCount}${layer.matchedCount !== null ? ` de ${layer.matchedCount}` : ''}).`
                                  : null,
                                layer.invalidGeometriesSkipped > 0
                                  ? `${layer.invalidGeometriesSkipped} geometria(s) ignorada(s).`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' • ')}
                        </p>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>

            {result.evidences.features.length > 0 && (
              <section
                aria-label="Evidências geográficas recortadas"
                className="space-y-2 rounded-lg border border-border bg-background p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-foreground">
                    Evidências ({result.evidences.features.length})
                  </h3>
                  {result.evidences.bbox && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-[11px] text-primary"
                      onClick={() => onFocusBounds(result.evidences.bbox!)}
                    >
                      <Maximize2 className="size-3" aria-hidden="true" />
                      Enquadrar
                    </Button>
                  )}
                </div>

                <ul className="space-y-1">
                  {result.evidences.features.slice(0, visibleEvidences).map((evidence) => {
                    const isSelected = evidence.properties.evidenceId === selectedEvidenceId
                    return (
                      <li key={evidence.properties.evidenceId}>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectEvidence(evidence)
                            requestAnimationFrame(() => {
                              evidenceCardRef.current?.scrollIntoView({
                                behavior: 'smooth',
                                block: 'start',
                              })
                            })
                          }}
                          className={`flex w-full items-start justify-between gap-2 rounded border px-2 py-1.5 text-left text-[11px] transition-colors ${
                            isSelected
                              ? 'border-rose-400 bg-rose-50 font-semibold text-rose-950'
                              : 'border-border/60 hover:bg-muted/60 text-foreground'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate">{evidence.properties.title}</p>
                            <p className="truncate text-[10px] font-normal text-muted-foreground">
                              {evidence.properties.layerShortName}
                            </p>
                          </div>
                          <span className="shrink-0 text-right text-rose-800 tabular-nums">
                            {areaHaFormat.format(evidence.properties.overlapAreaHa)} ha
                            <span className="block text-[10px] text-muted-foreground">
                              {pctFormat.format(evidence.properties.overlapPct)}%
                            </span>
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>

                {result.evidences.features.length > visibleEvidences && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 w-full text-[11px] text-primary"
                    onClick={() => setVisibleEvidences((n) => n + 30)}
                  >
                    Mostrar mais ({result.evidences.features.length - visibleEvidences} restantes)
                  </Button>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}
