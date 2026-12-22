import { Layers3 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { MapView } from '@/components/map-view'
import { MunicipalityPanel } from '@/components/municipality-panel'
import { fetchMunicipalities, fetchMunicipalityByPoint } from '@/lib/municipalities-api'
import type {
  BBox,
  MunicipalitiesFeatureCollection,
  MunicipalityFeature,
} from '@/types/municipality'

const RONDONIA_CENTER: [number, number] = [-63.1, -10.8]
const RONDONIA_ZOOM = 6

function App() {
  const [collection, setCollection] = useState<MunicipalitiesFeatureCollection | null>(null)
  const [totalCount, setTotalCount] = useState(0)
  const [stateBbox, setStateBbox] = useState<BBox | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [activeBbox, setActiveBbox] = useState<BBox | null>(null)
  const [selectedMunicipality, setSelectedMunicipality] = useState<MunicipalityFeature | null>(null)
  const [layerVisible, setLayerVisible] = useState(true)
  const [focusRequest, setFocusRequest] = useState<{ bbox: BBox; nonce: number } | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [retryCount, setRetryCount] = useState(0)
  const [isPointLookupPending, setIsPointLookupPending] = useState(false)
  const [pointLookupNote, setPointLookupNote] = useState<string | null>(null)

  const pointLookupAbortRef = useRef<AbortController | null>(null)
  const hasFittedInitialBoundsRef = useRef(false)
  const loadedFilterKeyRef = useRef<string | null>(null)

  const cancelPendingPointLookup = useCallback(() => {
    pointLookupAbortRef.current?.abort()
    pointLookupAbortRef.current = null
    setIsPointLookupPending(false)
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery.trim())
    }, 250)
    return () => clearTimeout(timer)
  }, [searchQuery])

  useEffect(() => {
    const controller = new AbortController()
    const filterKey = JSON.stringify({ q: debouncedQuery, bbox: activeBbox })
    let active = true

    async function load() {
      setIsLoading(true)
      setErrorMessage(null)

      try {
        const data = await fetchMunicipalities(
          {
            state: 'RO',
            q: debouncedQuery || undefined,
            bbox: activeBbox ?? undefined,
          },
          controller.signal,
        )
        if (!active) return

        loadedFilterKeyRef.current = filterKey
        setCollection(data)

        if (!debouncedQuery && !activeBbox) {
          setTotalCount(data.metadata.count)
          if (data.bbox) {
            setStateBbox(data.bbox)
            if (!hasFittedInitialBoundsRef.current) {
              hasFittedInitialBoundsRef.current = true
              setFocusRequest({ bbox: data.bbox, nonce: Date.now() })
            }
          }
        }
      } catch (error) {
        if (!active || controller.signal.aborted) return
        if (loadedFilterKeyRef.current !== filterKey) {
          setCollection(null)
          loadedFilterKeyRef.current = null
        }
        setErrorMessage(
          error instanceof Error
            ? error.message
            : 'Não foi possível carregar os municípios de Rondônia.',
        )
      } finally {
        if (active) setIsLoading(false)
      }
    }

    void load()

    return () => {
      active = false
      controller.abort()
    }
  }, [debouncedQuery, activeBbox, retryCount])

  useEffect(() => {
    return () => {
      pointLookupAbortRef.current?.abort()
    }
  }, [])

  const triggerFocusBounds = useCallback((bbox: BBox) => {
    setFocusRequest({ bbox, nonce: Date.now() })
  }, [])

  const handleSelectMunicipality = useCallback(
    (feature: MunicipalityFeature) => {
      cancelPendingPointLookup()
      setSelectedMunicipality(feature)
      setPointLookupNote(`Selecionado: ${feature.properties.name} (IBGE ${feature.properties.ibgeCode})`)
      triggerFocusBounds(feature.bbox)
    },
    [cancelPendingPointLookup, triggerFocusBounds],
  )

  const handleMapClickPoint = useCallback(
    (lng: number, lat: number, renderedIbgeCode: string | null) => {
      if (renderedIbgeCode && collection) {
        const localHit = collection.features.find(
          (item) => item.properties.ibgeCode === renderedIbgeCode,
        )
        if (localHit) {
          setSelectedMunicipality(localHit)
        }
      }

      pointLookupAbortRef.current?.abort()
      const controller = new AbortController()
      pointLookupAbortRef.current = controller

      setIsPointLookupPending(true)
      setPointLookupNote(null)

      void fetchMunicipalityByPoint(lng, lat, 'RO', controller.signal, renderedIbgeCode)
        .then((matched) => {
          if (controller.signal.aborted) return
          if (matched) {
            const isInCurrentFilter =
              !collection ||
              collection.features.some(
                (item) => item.properties.ibgeCode === matched.properties.ibgeCode,
              )
            setSelectedMunicipality(matched)
            setPointLookupNote(
              `PostGIS: ${matched.properties.name} (${matched.properties.ibgeCode})${
                isInCurrentFilter ? '' : ' — fora dos filtros ativos'
              }`,
            )
          } else {
            setSelectedMunicipality(null)
            setPointLookupNote('Ponto fora dos limites municipais de Rondônia.')
          }
        })
        .catch(() => {
          if (controller.signal.aborted) return
          setPointLookupNote(
            renderedIbgeCode
              ? 'Município selecionado via camada local.'
              : 'Consulta espacial indisponível.',
          )
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            pointLookupAbortRef.current = null
            setIsPointLookupPending(false)
          }
        })
    },
    [collection],
  )

  const handleResetView = useCallback(() => {
    cancelPendingPointLookup()
    setActiveBbox(null)
    setSearchQuery('')
    setDebouncedQuery('')
    setPointLookupNote(
      selectedMunicipality
        ? `Selecionado: ${selectedMunicipality.properties.name} (IBGE ${selectedMunicipality.properties.ibgeCode})`
        : null,
    )
  }, [cancelPendingPointLookup, selectedMunicipality])

  const features = collection?.features ?? []

  return (
    <div className="flex h-dvh min-h-80 flex-col">
      <header className="flex h-16 shrink-0 items-center justify-between gap-3 bg-[#0b4c32] px-4 text-white sm:gap-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[#107343]">
            <Layers3 className="size-5" aria-hidden="true" />
          </span>
          <h1 className="shrink-0 whitespace-nowrap text-lg font-semibold tracking-tight sm:text-2xl">
            AgroRisk AI
          </h1>
          <span className="truncate border-l border-white/30 pl-2.5 text-xs text-[#d0e3d7] sm:pl-4 sm:text-base">
            Malha Municipal • Rondônia
          </span>
        </div>
        <span className="hidden rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-[#d0e3d7] sm:inline-flex">
          GeoJSON • EPSG:4326
        </span>
      </header>

      <main className="flex min-h-0 flex-1 flex-col md:flex-row">
        <MunicipalityPanel
          features={features}
          totalCount={totalCount}
          sourceYear={collection?.metadata.sourceYear ?? null}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          selectedMunicipality={selectedMunicipality}
          onSelectMunicipality={handleSelectMunicipality}
          onClearSelection={() => {
            cancelPendingPointLookup()
            setSelectedMunicipality(null)
            setPointLookupNote(null)
          }}
          onFocusBounds={triggerFocusBounds}
          layerVisible={layerVisible}
          onToggleLayer={() => setLayerVisible((current) => !current)}
          activeBbox={activeBbox}
          onClearBboxFilter={() => setActiveBbox(null)}
          isLoading={isLoading}
          errorMessage={errorMessage}
          onRetry={() => setRetryCount((count) => count + 1)}
        />

        <MapView
          initialCenter={RONDONIA_CENTER}
          initialZoom={RONDONIA_ZOOM}
          locationLabel="Rondônia, RO"
          styleUrl="https://tiles.openfreemap.org/styles/liberty"
          featureCollection={collection}
          stateBbox={stateBbox}
          selectedMunicipality={selectedMunicipality}
          layerVisible={layerVisible}
          focusRequest={focusRequest}
          isLoadingData={isLoading}
          isPointLookupPending={isPointLookupPending}
          pointLookupNote={pointLookupNote}
          onMapClickPoint={handleMapClickPoint}
          onFilterByViewport={setActiveBbox}
          onResetView={handleResetView}
        />
      </main>
    </div>
  )
}

export default App
