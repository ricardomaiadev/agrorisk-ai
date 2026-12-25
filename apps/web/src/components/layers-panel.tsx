import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  Database,
  Eye,
  EyeOff,
  Info,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldAlert,
  Trees,
  TriangleAlert,
  X,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { AreaFeature } from '@/types/area'
import type {
  LayerCatalogItem,
  LayerCategory,
  LayerFeature,
  LayerId,
  LayerQueryMode,
  LayerRuntimeState,
} from '@/types/layer'
import type { BBox } from '@/types/municipality'

const areaHaFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const pctFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 2,
})

const CATEGORY_ICON: Record<LayerCategory, typeof Trees> = {
  conservation_unit: Trees,
  embargo: ShieldAlert,
  deforestation_alert: TriangleAlert,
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

function formatFetchedTime(isoString: string): string {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return isoString
  return date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

type LayersPanelProps = {
  catalog: LayerCatalogItem[]
  catalogLoading: boolean
  catalogError: string | null
  onRetryCatalog: () => void
  layerStates: Record<string, LayerRuntimeState>
  onToggleLayer: (layerId: LayerId) => void
  onRetryLayer: (layerId: LayerId) => void
  onRefreshVisibleLayers: () => void
  queryMode: LayerQueryMode
  onQueryModeChange: (mode: LayerQueryMode) => void
  selectedQueryAreaId: string
  onSelectedQueryAreaIdChange: (areaId: string) => void
  savedAreas: AreaFeature[]
  currentViewportBbox: BBox | null
  selectedFeature: LayerFeature | null
  onSelectFeature: (feature: LayerFeature) => void
  onClearSelectedFeature: () => void
}

function LayerStatusBanner({
  state,
  onRetry,
}: {
  state: LayerRuntimeState
  onRetry: () => void
}) {
  if (state.loading) {
    return (
      <div
        role="status"
        className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-2 text-xs text-muted-foreground"
      >
        <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" aria-hidden="true" />
        <span>Consultando fonte oficial sob demanda...</span>
      </div>
    )
  }

  if (state.unavailable || state.errorMessage) {
    return (
      <div
        role="alert"
        className="rounded-md border border-red-300 bg-red-50 px-2.5 py-2 text-xs text-red-950"
      >
        <p className="flex items-start gap-1.5 font-semibold">
          <CloudOff className="mt-0.5 size-3.5 shrink-0 text-red-700" aria-hidden="true" />
          <span>
            {state.unavailable ? 'Fonte oficial indisponível' : 'Erro na consulta'}
          </span>
        </p>
        <p className="mt-1 leading-snug text-red-900/90">
          {state.errorMessage ??
            'Não é possível confirmar ausência de ocorrências enquanto a fonte oficial estiver indisponível.'}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="mt-2 h-7 border-red-300 bg-white text-xs text-red-900 hover:bg-red-100"
        >
          <RefreshCw className="size-3" aria-hidden="true" />
          Tentar novamente
        </Button>
      </div>
    )
  }

  const metadata = state.collection?.metadata
  if (!metadata) return null

  if (metadata.sourceStatus === 'outside_coverage') {
    return (
      <div
        role="alert"
        className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs text-amber-950"
      >
        <p className="flex items-start gap-1.5 font-semibold">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-700" aria-hidden="true" />
          <span>Fora da cobertura oficial</span>
        </p>
        <p className="mt-1 leading-snug opacity-90">
          {metadata.sourceMessage ??
            'O recorte atual está fora da cobertura territorial desta camada. Não é possível confirmar ausência de ocorrências.'}
        </p>
      </div>
    )
  }

  if (metadata.sourceStatus === 'bbox_too_large') {
    return (
      <div
        role="status"
        className="rounded-md border border-sky-300 bg-sky-50 px-2.5 py-2 text-xs text-sky-950"
      >
        <p className="flex items-start gap-1.5 font-semibold">
          <Info className="mt-0.5 size-3.5 shrink-0 text-sky-700" aria-hidden="true" />
          <span>Recorte muito amplo</span>
        </p>
        <p className="mt-1 leading-snug opacity-90">
          {metadata.sourceMessage ??
            'Aproxime o mapa ou selecione uma área de interesse menor para consultar esta camada sob demanda.'}
        </p>
      </div>
    )
  }

  if (metadata.count === 0) {
    const isPotentiallyIncomplete =
      metadata.truncated ||
      metadata.coverageStatus !== 'full' ||
      metadata.invalidGeometriesSkipped > 0 ||
      metadata.filters.areaId !== null

    if (isPotentiallyIncomplete) {
      const reasons: string[] = []
      if (metadata.truncated) {
        reasons.push(
          `resultado limitado na fonte (${metadata.matchedCount ?? 'total desconhecido'} feições no recorte)`,
        )
      } else if (metadata.filters.areaId !== null) {
        reasons.push(
          'a interseção espacial é calculada após o limite de feições retornado pela fonte oficial',
        )
      }
      if (metadata.coverageStatus === 'partial' && metadata.sourceMessage) {
        reasons.push(metadata.sourceMessage)
      }
      if (metadata.invalidGeometriesSkipped > 0) {
        reasons.push(
          `${metadata.invalidGeometriesSkipped} geometria(s) inválida(s) ignorada(s) na validação PostGIS`,
        )
      }
      return (
        <div
          role="alert"
          className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs text-amber-950"
        >
          <p className="flex items-start gap-1.5 font-semibold">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-700" aria-hidden="true" />
            <span>Nenhuma ocorrência exibida (não conclusivo)</span>
          </p>
          <p className="mt-1 leading-snug opacity-90">
            {reasons.join(' • ')} Não é possível confirmar ausência total de ocorrências.
          </p>
          <p className="mt-0.5 text-[11px] opacity-80">
            Consultado às {formatFetchedTime(metadata.fetchedAt)}
            {metadata.cached ? ' • cache' : ''}
          </p>
        </div>
      )
    }

    return (
      <div
        role="status"
        className="rounded-md border border-emerald-200 bg-emerald-50/70 px-2.5 py-2 text-xs text-emerald-950"
      >
        <p className="flex items-start gap-1.5 font-medium">
          <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
          <span>Sem ocorrências neste recorte (fonte oficial consultada).</span>
        </p>
        <p className="mt-0.5 text-[11px] text-emerald-900/80">
          Consultado às {formatFetchedTime(metadata.fetchedAt)}
          {metadata.cached ? ' • cache' : ''}
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
        <span className="rounded bg-primary/10 px-1.5 py-0.5 font-semibold text-primary tabular-nums">
          {metadata.count} {metadata.count === 1 ? 'feição' : 'feições'}
          {metadata.truncated && metadata.matchedCount !== null
            ? ` de ${metadata.matchedCount}`
            : ''}
        </span>
        {metadata.cached && (
          <span className="inline-flex items-center gap-0.5 rounded bg-muted px-1.5 py-0.5">
            <Database className="size-3" aria-hidden="true" />
            cache
          </span>
        )}
        <span>às {formatFetchedTime(metadata.fetchedAt)}</span>
      </div>

      {metadata.truncated && (
        <p className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-950">
          Resultado limitado às primeiras {metadata.count} feições (total estimado:{' '}
          {metadata.matchedCount ?? 'desconhecido'}).{' '}
          {metadata.filters.areaId !== null
            ? 'Em consultas por imóvel/AOI, o limite é aplicado pela fonte oficial antes do cruzamento espacial.'
            : 'Aproxime o mapa para detalhar.'}
        </p>
      )}

      {metadata.coverageStatus === 'partial' && metadata.sourceMessage && (
        <p className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-950">
          {metadata.sourceMessage}
        </p>
      )}

      {metadata.invalidGeometriesSkipped > 0 && (
        <p className="text-[11px] text-muted-foreground">
          {metadata.invalidGeometriesSkipped} geometria(s) inválida(s) ignorada(s) na validação PostGIS.
        </p>
      )}
    </div>
  )
}

export function LayersPanel({
  catalog,
  catalogLoading,
  catalogError,
  onRetryCatalog,
  layerStates,
  onToggleLayer,
  onRetryLayer,
  onRefreshVisibleLayers,
  queryMode,
  onQueryModeChange,
  selectedQueryAreaId,
  onSelectedQueryAreaIdChange,
  savedAreas,
  currentViewportBbox,
  selectedFeature,
  onSelectFeature,
  onClearSelectedFeature,
}: LayersPanelProps) {
  const [visibleLimits, setVisibleLimits] = useState<Record<string, number>>({})
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const activeCount = catalog.filter((item) => layerStates[item.id]?.visible).length
  const anyLoading = catalog.some((item) => layerStates[item.id]?.loading)
  const selectedLayerCatalog = selectedFeature
    ? catalog.find((item) => item.id === selectedFeature.properties.layerId) ?? null
    : null

  return (
    <div aria-label="Painel de camadas socioambientais" className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-3 border-b border-border p-4">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-foreground">
            Camadas Socioambientais
          </h2>
          <p className="text-xs text-muted-foreground">
            Consultas sob demanda a geosserviços públicos oficiais (OGC WFS 2.0.0) com validação PostGIS.
          </p>
        </div>

        <div className="space-y-2 rounded-lg border border-border bg-muted/25 p-2.5">
          <div className="grid grid-cols-2 gap-1 rounded-md bg-muted p-0.5 text-xs font-medium">
            <button
              type="button"
              onClick={() => onQueryModeChange('viewport')}
              aria-pressed={queryMode === 'viewport'}
              className={`rounded px-2 py-1 transition-colors ${
                queryMode === 'viewport'
                  ? 'bg-background text-primary shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Área visível
            </button>
            <button
              type="button"
              onClick={() => onQueryModeChange('area')}
              aria-pressed={queryMode === 'area'}
              className={`rounded px-2 py-1 transition-colors ${
                queryMode === 'area'
                  ? 'bg-background text-primary shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Por imóvel/AOI
            </button>
          </div>

          {queryMode === 'area' ? (
            <div className="space-y-1.5">
              <label htmlFor="layer-aoi-select" className="sr-only">
                Selecionar área de interesse
              </label>
              <select
                id="layer-aoi-select"
                value={selectedQueryAreaId}
                onChange={(event) => onSelectedQueryAreaIdChange(event.target.value)}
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
              {savedAreas.length === 0 && (
                <p className="text-[11px] text-muted-foreground">
                  Cadastre uma área na aba Áreas para calcular interseções e percentuais.
                </p>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground tabular-nums">
              {currentViewportBbox
                ? `Recorte atual: ${currentViewportBbox.map((n) => n.toFixed(2)).join(', ')}`
                : 'Aguardando enquadramento do mapa.'}
            </p>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={
              activeCount === 0 ||
              anyLoading ||
              (queryMode === 'area' && !selectedQueryAreaId)
            }
            onClick={onRefreshVisibleLayers}
            className="h-8 w-full border-primary/35 text-xs text-primary"
          >
            {anyLoading ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="size-3.5" aria-hidden="true" />
            )}
            {queryMode === 'area'
              ? 'Consultar interseções na AOI'
              : 'Consultar recorte atual'}
          </Button>
        </div>
      </div>

      <div ref={scrollContainerRef} className="min-h-0 flex-1 overflow-y-auto p-3">
        {selectedFeature && (
          <article className="mb-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold tracking-wider text-primary uppercase">
                  {selectedLayerCatalog?.shortName ?? selectedFeature.properties.layerId}
                </p>
                <h3 className="mt-0.5 font-semibold leading-snug text-foreground">
                  {selectedFeature.properties.title}
                </h3>
                {selectedFeature.properties.subtitle && (
                  <p className="mt-0.5 text-muted-foreground">
                    {selectedFeature.properties.subtitle}
                  </p>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={onClearSelectedFeature}
                aria-label="Fechar detalhes da feição"
              >
                <X className="size-3.5" aria-hidden="true" />
              </Button>
            </div>

            <dl className="mt-2.5 grid grid-cols-2 gap-x-2 gap-y-1.5 border-t border-primary/15 pt-2 tabular-nums">
              {selectedFeature.properties.featureAreaHa !== null && (
                <div>
                  <dt className="text-[10px] text-muted-foreground">Área da feição</dt>
                  <dd className="font-medium text-foreground">
                    {areaHaFormat.format(selectedFeature.properties.featureAreaHa)} ha
                  </dd>
                </div>
              )}
              {selectedFeature.properties.overlapAreaHa !== null && (
                <div>
                  <dt className="text-[10px] text-muted-foreground">Sobreposição</dt>
                  <dd className="font-semibold text-red-800">
                    {areaHaFormat.format(selectedFeature.properties.overlapAreaHa)} ha
                    {selectedFeature.properties.overlapPct !== null
                      ? ` (${pctFormat.format(selectedFeature.properties.overlapPct)}%)`
                      : ''}
                  </dd>
                </div>
              )}
              {selectedFeature.properties.municipality && (
                <div className="col-span-2">
                  <dt className="text-[10px] text-muted-foreground">Município / UF</dt>
                  <dd className="text-foreground">
                    {selectedFeature.properties.municipality}
                    {selectedFeature.properties.stateAbbr
                      ? ` (${selectedFeature.properties.stateAbbr})`
                      : ''}
                  </dd>
                </div>
              )}
              {selectedFeature.properties.referenceDate && (
                <div>
                  <dt className="text-[10px] text-muted-foreground">Data de referência</dt>
                  <dd className="text-foreground">{selectedFeature.properties.referenceDate}</dd>
                </div>
              )}
            </dl>

            {Object.keys(selectedFeature.properties.attributes).length > 0 && (
              <details className="mt-2 border-t border-primary/15 pt-2">
                <summary className="cursor-pointer font-medium text-primary hover:underline">
                  Atributos oficiais
                </summary>
                <dl className="mt-1.5 space-y-1 text-[11px]">
                  {Object.entries(selectedFeature.properties.attributes).map(([key, value]) => (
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

            {selectedLayerCatalog && (
              <p className="mt-2 border-t border-primary/15 pt-1.5 text-[10px] text-muted-foreground">
                Fonte: {selectedLayerCatalog.attribution} • {selectedLayerCatalog.license}
              </p>
            )}
          </article>
        )}

        {catalogLoading ? (
          <div className="flex items-center gap-2 rounded-lg border border-border p-3 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
            <span>Carregando catálogo de camadas oficiais...</span>
          </div>
        ) : catalogError ? (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900"
          >
            <p className="font-semibold">Não foi possível carregar o catálogo</p>
            <p className="mt-1 opacity-90">{catalogError}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRetryCatalog}
              className="mt-2 h-7 border-red-300 bg-white text-xs text-red-900 hover:bg-red-100"
            >
              <RefreshCw className="size-3" aria-hidden="true" />
              Tentar novamente
            </Button>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {catalog.map((layer) => {
              const state: LayerRuntimeState = layerStates[layer.id] ?? {
                visible: false,
                loading: false,
                collection: null,
                errorMessage: null,
                unavailable: false,
              }
              const Icon = CATEGORY_ICON[layer.category] ?? MapPin
              const loadedFeatures = state.collection?.features ?? []

              return (
                <li
                  key={layer.id}
                  className={`rounded-lg border p-3 transition-colors ${
                    state.visible
                      ? 'border-primary/40 bg-background shadow-xs'
                      : 'border-border bg-background/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="inline-block size-3 shrink-0 rounded-sm border"
                          style={{
                            backgroundColor: layer.style.fillColor,
                            borderColor: layer.style.lineColor,
                            opacity: Math.min(1, layer.style.fillOpacity + 0.45),
                          }}
                        />
                        <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <h3 className="truncate text-xs font-semibold text-foreground">
                          {layer.shortName}
                        </h3>
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                        {layer.description}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1 text-[10px]">
                        <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground">
                          {layer.agency}
                        </span>
                        <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">
                          {layer.coverageLabel}
                        </span>
                        <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">
                          máx. {layer.maxQuerySpanDeg}°
                        </span>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant={state.visible ? 'default' : 'outline'}
                      size="icon-sm"
                      aria-pressed={state.visible}
                      aria-label={`${state.visible ? 'Ocultar' : 'Ativar'} camada ${layer.shortName}`}
                      onClick={() => onToggleLayer(layer.id)}
                      className="shrink-0"
                    >
                      {state.visible ? (
                        <Eye className="size-4" aria-hidden="true" />
                      ) : (
                        <EyeOff className="size-4" aria-hidden="true" />
                      )}
                    </Button>
                  </div>

                  {state.visible && (
                    <div className="mt-2.5 space-y-2 border-t border-border/70 pt-2">
                      <LayerStatusBanner state={state} onRetry={() => onRetryLayer(layer.id)} />

                      {!state.loading && !state.unavailable && loadedFeatures.length > 0 && (
                        <ul className="max-h-36 space-y-1 overflow-y-auto pr-0.5">
                          {loadedFeatures
                            .slice(0, visibleLimits[layer.id] ?? 30)
                            .map((feature) => {
                              const isSelected =
                                selectedFeature?.properties.layerId === layer.id &&
                                selectedFeature.id === feature.id
                              return (
                                <li key={feature.id}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                    onSelectFeature(feature)
                                    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
                                  }}
                                    className={`flex w-full items-start justify-between gap-2 rounded px-2 py-1 text-left text-[11px] transition-colors ${
                                      isSelected
                                        ? 'bg-primary/10 font-semibold text-primary'
                                        : 'hover:bg-muted/70 text-foreground'
                                    }`}
                                  >
                                    <span className="min-w-0 truncate">
                                      {feature.properties.title}
                                    </span>
                                    {feature.properties.overlapAreaHa !== null ? (
                                      <span className="shrink-0 text-red-700 tabular-nums">
                                        {areaHaFormat.format(feature.properties.overlapAreaHa)} ha
                                        {feature.properties.overlapPct !== null
                                          ? ` (${pctFormat.format(feature.properties.overlapPct)}%)`
                                          : ''}
                                      </span>
                                    ) : feature.properties.featureAreaHa !== null ? (
                                      <span className="shrink-0 text-muted-foreground tabular-nums">
                                        {areaHaFormat.format(feature.properties.featureAreaHa)} ha
                                      </span>
                                    ) : null}
                                  </button>
                                </li>
                              )
                            })}
                          {loadedFeatures.length > (visibleLimits[layer.id] ?? 30) && (
                            <li className="pt-0.5">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-6 w-full text-[11px] text-primary"
                                onClick={() =>
                                  setVisibleLimits((current) => ({
                                    ...current,
                                    [layer.id]: (current[layer.id] ?? 30) + 30,
                                  }))
                                }
                              >
                                Mostrar mais ({loadedFeatures.length - (visibleLimits[layer.id] ?? 30)} restantes)
                              </Button>
                            </li>
                          )}
                        </ul>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
