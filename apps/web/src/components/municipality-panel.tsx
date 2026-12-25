import {
  AlertCircle,
  Compass,
  Eye,
  EyeOff,
  Filter,
  Loader2,
  MapPin,
  Maximize2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { BBox, MunicipalityFeature } from '@/types/municipality'

const areaFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const coordFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
})

type MunicipalityPanelProps = {
  features: MunicipalityFeature[]
  totalCount: number
  loadedStates: string[]
  sourceYear: number | null
  searchQuery: string
  onSearchChange: (value: string) => void
  selectedMunicipality: MunicipalityFeature | null
  onSelectMunicipality: (feature: MunicipalityFeature) => void
  onClearSelection: () => void
  onFocusBounds: (bbox: BBox) => void
  layerVisible: boolean
  onToggleLayer: () => void
  activeBbox: BBox | null
  onClearBboxFilter: () => void
  isLoading: boolean
  errorMessage: string | null
  onRetry: () => void
}

export function MunicipalityPanel({
  features,
  totalCount,
  loadedStates,
  sourceYear,
  searchQuery,
  onSearchChange,
  selectedMunicipality,
  onSelectMunicipality,
  onClearSelection,
  onFocusBounds,
  layerVisible,
  onToggleLayer,
  activeBbox,
  onClearBboxFilter,
  isLoading,
  errorMessage,
  onRetry,
}: MunicipalityPanelProps) {
  return (
    <div
      aria-label="Painel de municípios"
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex flex-col gap-3 border-b border-border p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-foreground">
              Malha Municipal
            </h2>
            <p className="text-xs text-muted-foreground">
              {isLoading
                ? 'Carregando malha GeoJSON (EPSG:4326)...'
                : `${features.length} ${features.length === 1 ? 'município exibido' : 'municípios exibidos'}${
                    totalCount > 0 && features.length !== totalCount ? ` de ${totalCount}` : ''
                  }${loadedStates.length > 0 ? ` • ${loadedStates.join(', ')}` : ''}${
                    sourceYear
                      ? ` • IBGE ${sourceYear}`
                      : features.length > 0
                        ? ' • múltiplas edições IBGE'
                        : ''
                  }`}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onToggleLayer}
            aria-pressed={layerVisible}
            className="shrink-0 border-primary/30 text-primary"
            title={layerVisible ? 'Ocultar camada municipal' : 'Exibir camada municipal'}
          >
            {layerVisible ? <Eye className="size-4" aria-hidden="true" /> : <EyeOff className="size-4" aria-hidden="true" />}
            <span className="sr-only sm:not-sr-only">{layerVisible ? 'Camada' : 'Oculta'}</span>
          </Button>
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            id="municipality-search"
            name="municipalitySearch"
            type="search"
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            maxLength={100}
            placeholder="Buscar por nome ou código IBGE..."
            aria-label="Buscar município por nome ou código IBGE"
            className="h-9 w-full rounded-lg border border-border bg-white pr-8 pl-9 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Limpar busca"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {activeBbox && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/25 bg-primary/5 px-3 py-1.5 text-xs text-primary">
            <span className="flex items-center gap-1.5 font-medium">
              <Filter className="size-3.5 shrink-0" aria-hidden="true" />
              Filtro espacial (bbox) ativo
            </span>
            <button
              type="button"
              onClick={onClearBboxFilter}
              className="font-semibold underline underline-offset-2 hover:text-foreground"
            >
              Limpar
            </button>
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {selectedMunicipality && (
          <section
            aria-label="Detalhes do município selecionado"
            className="border-b border-border bg-[#eef3ea] p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="truncate text-base font-semibold text-primary">
                    {selectedMunicipality.properties.name}
                  </h3>
                  <span className="shrink-0 rounded bg-primary px-1.5 py-0.5 text-[11px] font-semibold text-primary-foreground">
                    {selectedMunicipality.properties.stateAbbr}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                  Código IBGE: <strong className="text-foreground">{selectedMunicipality.properties.ibgeCode}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={onClearSelection}
                aria-label="Limpar seleção do município"
                className="rounded-md p-1 text-muted-foreground hover:bg-white/70 hover:text-foreground"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-md border border-border/80 bg-white/85 px-2.5 py-1.5">
                <dt className="text-muted-foreground">Área territorial</dt>
                <dd className="mt-0.5 font-semibold text-foreground tabular-nums">
                  {areaFormat.format(selectedMunicipality.properties.areaKm2)} km²
                </dd>
              </div>
              <div className="rounded-md border border-border/80 bg-white/85 px-2.5 py-1.5">
                <dt className="text-muted-foreground">Edição IBGE</dt>
                <dd className="mt-0.5 font-semibold text-foreground tabular-nums">
                  {selectedMunicipality.properties.sourceYear} • EPSG:4326
                </dd>
              </div>
              <div className="col-span-2 rounded-md border border-border/80 bg-white/85 px-2.5 py-1.5">
                <dt className="flex items-center gap-1 text-muted-foreground">
                  <Compass className="size-3" aria-hidden="true" />
                  Ponto de referência (Lat / Lng)
                </dt>
                <dd className="mt-0.5 font-medium text-foreground tabular-nums">
                  {coordFormat.format(selectedMunicipality.properties.centroid[1])}°,{' '}
                  {coordFormat.format(selectedMunicipality.properties.centroid[0])}°
                </dd>
              </div>
            </dl>

            <div className="mt-3 flex gap-2">
              <Button
                type="button"
                size="sm"
                className="flex-1 bg-primary text-primary-foreground hover:bg-primary/90"
                onClick={() => onFocusBounds(selectedMunicipality.bbox)}
              >
                <Maximize2 className="size-3.5" aria-hidden="true" />
                Enquadrar município
              </Button>
            </div>
          </section>
        )}

        <div className="p-2">
          {errorMessage ? (
            <div
              role="alert"
              className="m-2 flex flex-col gap-3 rounded-lg border border-destructive/30 bg-white p-4 text-sm"
            >
              <div className="flex items-start gap-2 text-destructive">
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Erro ao carregar municípios</p>
                  <p className="mt-1 text-xs text-muted-foreground">{errorMessage}</p>
                </div>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Tentar novamente
              </Button>
            </div>
          ) : isLoading && features.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
              <span>Consultando API GeoJSON...</span>
            </div>
          ) : features.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-muted-foreground">
              Nenhum município encontrado para os filtros aplicados.
            </div>
          ) : (
            <ul className="space-y-1" role="list">
              {features.map((feature) => {
                const isSelected =
                  selectedMunicipality?.properties.ibgeCode === feature.properties.ibgeCode
                return (
                  <li key={feature.properties.ibgeCode}>
                    <button
                      type="button"
                      onClick={() => onSelectMunicipality(feature)}
                      aria-current={isSelected ? 'true' : undefined}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left transition-colors ${
                        isSelected
                          ? 'bg-primary text-primary-foreground shadow-xs'
                          : 'hover:bg-muted text-foreground'
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 text-sm font-medium">
                          <MapPin
                            className={`size-3.5 shrink-0 ${
                              isSelected ? 'text-primary-foreground' : 'text-primary'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="truncate">{feature.properties.name}</span>
                        </span>
                        <span
                          className={`block pl-5 text-[11px] tabular-nums ${
                            isSelected ? 'text-primary-foreground/80' : 'text-muted-foreground'
                          }`}
                        >
                          IBGE {feature.properties.ibgeCode}
                        </span>
                      </span>
                      <span
                        className={`shrink-0 text-xs tabular-nums ${
                          isSelected ? 'text-primary-foreground/90' : 'text-muted-foreground'
                        }`}
                      >
                        {areaFormat.format(feature.properties.areaKm2)} km²
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
