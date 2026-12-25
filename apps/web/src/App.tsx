import { Layers3 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AreasPanel, type DraftState } from '@/components/areas-panel'
import { MapView } from '@/components/map-view'
import { MunicipalityPanel } from '@/components/municipality-panel'
import {
  createArea,
  deleteArea,
  fetchAreas,
  previewAreaGeometry,
  updateArea,
} from '@/lib/areas-api'
import { fetchMunicipalities, fetchMunicipalityByPoint } from '@/lib/municipalities-api'
import type {
  AreaFeature,
  AreaGeometryInput,
  AreaOrigin,
  AreasFeatureCollection,
  CreateAreaPayload,
  UpdateAreaPayload,
} from '@/types/area'
import type {
  BBox,
  MunicipalitiesFeatureCollection,
  MunicipalityFeature,
} from '@/types/municipality'

const BRAZIL_CENTER: [number, number] = [-53.2, -14.2]
const BRAZIL_ZOOM = 4

type SidebarTab = 'municipalities' | 'areas'

function App() {
  const [activeTab, setActiveTab] = useState<SidebarTab>('municipalities')

  // Municipalities (v0.2.0) state
  const [collection, setCollection] = useState<MunicipalitiesFeatureCollection | null>(null)
  const [totalCount, setTotalCount] = useState(0)
  const [loadedStates, setLoadedStates] = useState<string[]>([])
  const [coverageBbox, setCoverageBbox] = useState<BBox | null>(null)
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

  // Areas of interest & rural properties (v0.3.0) state
  const [areasCollection, setAreasCollection] = useState<AreasFeatureCollection | null>(null)
  const [areasOriginFilter, setAreasOriginFilter] = useState<AreaOrigin | 'all'>('all')
  const [areasSearch, setAreasSearch] = useState('')
  const [debouncedAreasSearch, setDebouncedAreasSearch] = useState('')
  const [selectedArea, setSelectedArea] = useState<AreaFeature | null>(null)
  const [areasLoading, setAreasLoading] = useState(false)
  const [areasError, setAreasError] = useState<string | null>(null)
  const [areasReloadTick, setAreasReloadTick] = useState(0)
  const [isDrawing, setIsDrawing] = useState(false)
  const [drawVertices, setDrawVertices] = useState<[number, number][]>([])
  const [addCenterVertexNonce, setAddCenterVertexNonce] = useState(0)
  const [draft, setDraft] = useState<DraftState | null>(null)
  const [isSavingArea, setIsSavingArea] = useState(false)
  const [saveAreaError, setSaveAreaError] = useState<string | null>(null)

  const pointLookupAbortRef = useRef<AbortController | null>(null)
  const previewAbortRef = useRef<AbortController | null>(null)
  const activeDraftIdRef = useRef<string | null>(null)
  const draftCounterRef = useRef(0)
  const hasFittedInitialBoundsRef = useRef(false)
  const loadedFilterKeyRef = useRef<string | null>(null)

  const nextDraftId = useCallback(() => {
    draftCounterRef.current += 1
    return `draft-${draftCounterRef.current}`
  }, [])

  const cancelPendingPointLookup = useCallback(() => {
    pointLookupAbortRef.current?.abort()
    pointLookupAbortRef.current = null
    setIsPointLookupPending(false)
  }, [])

  const discardDraft = useCallback(() => {
    previewAbortRef.current?.abort()
    previewAbortRef.current = null
    activeDraftIdRef.current = null
    setDraft(null)
    setSaveAreaError(null)
  }, [])

  const switchTab = useCallback(
    (tab: SidebarTab) => {
      if (tab !== 'areas' && isDrawing) {
        setIsDrawing(false)
        setDrawVertices([])
      }
      setActiveTab(tab)
    },
    [isDrawing],
  )

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery.trim())
    }, 250)
    return () => clearTimeout(timer)
  }, [searchQuery])

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedAreasSearch(areasSearch.trim())
    }, 250)
    return () => clearTimeout(timer)
  }, [areasSearch])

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
          const states = Array.from(
            new Set(data.features.map((feature) => feature.properties.stateAbbr).filter(Boolean)),
          ).sort()
          setLoadedStates(states)
          if (data.bbox) {
            setCoverageBbox(data.bbox)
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
            : 'Não foi possível carregar a malha municipal.',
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
    const controller = new AbortController()
    let active = true

    async function loadAreas() {
      setAreasLoading(true)
      setAreasError(null)
      try {
        const data = await fetchAreas(
          {
            origin: areasOriginFilter === 'all' ? undefined : areasOriginFilter,
            q: debouncedAreasSearch || undefined,
          },
          controller.signal,
        )
        if (!active) return
        setAreasCollection(data)
      } catch (error) {
        if (!active || controller.signal.aborted) return
        setAreasError(
          error instanceof Error ? error.message : 'Não foi possível carregar as áreas salvas.',
        )
      } finally {
        if (active) setAreasLoading(false)
      }
    }

    void loadAreas()

    return () => {
      active = false
      controller.abort()
    }
  }, [areasOriginFilter, debouncedAreasSearch, areasReloadTick])

  useEffect(() => {
    return () => {
      pointLookupAbortRef.current?.abort()
      previewAbortRef.current?.abort()
    }
  }, [])

  const triggerFocusBounds = useCallback((bbox: BBox) => {
    setFocusRequest({ bbox, nonce: Date.now() })
  }, [])

  const runPreviewForDraft = useCallback(
    (initial: Omit<DraftState, 'draftId' | 'preview' | 'isPreviewLoading' | 'previewError'>) => {
      previewAbortRef.current?.abort()
      const controller = new AbortController()
      previewAbortRef.current = controller

      const draftId = nextDraftId()
      activeDraftIdRef.current = draftId
      setSaveAreaError(null)
      setDraft({
        ...initial,
        draftId,
        preview: null,
        isPreviewLoading: true,
        previewError: null,
      })

      void previewAreaGeometry(initial.geometry, controller.signal)
        .then((preview) => {
          if (controller.signal.aborted || activeDraftIdRef.current !== draftId) return
          setDraft((current) =>
            current && current.draftId === draftId
              ? { ...current, preview, isPreviewLoading: false, previewError: null }
              : current,
          )
          triggerFocusBounds(preview.bbox)
        })
        .catch((error) => {
          if (controller.signal.aborted || activeDraftIdRef.current !== draftId) return
          setDraft((current) =>
            current && current.draftId === draftId
              ? {
                  ...current,
                  isPreviewLoading: false,
                  previewError:
                    error instanceof Error
                      ? error.message
                      : 'Geometria inválida para análise no PostGIS.',
                }
              : current,
          )
        })
    },
    [nextDraftId, triggerFocusBounds],
  )

  const handleReplaceDraftGeometry = useCallback(
    (geometry: AreaGeometryInput, sourceLabel: string) => {
      if (!draft) return
      previewAbortRef.current?.abort()
      const controller = new AbortController()
      previewAbortRef.current = controller

      const currentDraftId = draft.draftId
      setSaveAreaError(null)
      setDraft((current) =>
        current && current.draftId === currentDraftId
          ? {
              ...current,
              geometry,
              geometryChanged: true,
              initialSourceName: current.initialSourceName || sourceLabel,
              preview: null,
              isPreviewLoading: true,
              previewError: null,
            }
          : current,
      )

      void previewAreaGeometry(geometry, controller.signal)
        .then((preview) => {
          if (controller.signal.aborted || activeDraftIdRef.current !== currentDraftId) return
          setDraft((current) =>
            current && current.draftId === currentDraftId
              ? { ...current, preview, isPreviewLoading: false, previewError: null }
              : current,
          )
          triggerFocusBounds(preview.bbox)
        })
        .catch((error) => {
          if (controller.signal.aborted || activeDraftIdRef.current !== currentDraftId) return
          setDraft((current) =>
            current && current.draftId === currentDraftId
              ? {
                  ...current,
                  isPreviewLoading: false,
                  previewError:
                    error instanceof Error
                      ? error.message
                      : 'Geometria inválida para análise no PostGIS.',
                }
              : current,
          )
        })
    },
    [draft, triggerFocusBounds],
  )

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

      void fetchMunicipalityByPoint(lng, lat, undefined, controller.signal, renderedIbgeCode)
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
            setPointLookupNote(
              'Ponto fora da cobertura territorial dos dados importados (não implica ausência de ocorrências).',
            )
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

  const handleFinishDrawing = useCallback(() => {
    if (drawVertices.length < 3) return
    const ring = [...drawVertices, drawVertices[0]!]
    const geometry: AreaGeometryInput = {
      type: 'Polygon',
      coordinates: [ring],
    }
    setIsDrawing(false)
    setDrawVertices([])
    setSelectedArea(null)
    runPreviewForDraft({
      mode: 'create',
      initialOrigin: 'drawn',
      geometry,
      geometryChanged: true,
    })
  }, [drawVertices, runPreviewForDraft])

  const handleStartImport = useCallback(
    (
      geometry: AreaGeometryInput,
      meta: { suggestedName: string | null; suggestedCarCode: string | null; sourceLabel: string },
    ) => {
      setIsDrawing(false)
      setDrawVertices([])
      setSelectedArea(null)
      runPreviewForDraft({
        mode: 'create',
        initialOrigin: 'imported',
        initialName: meta.suggestedName ?? '',
        initialCarCode: '',
        detectedCarCode: meta.suggestedCarCode,
        initialSourceName: meta.sourceLabel,
        geometry,
        geometryChanged: true,
      })
    },
    [runPreviewForDraft],
  )

  const handleSaveCreate = useCallback(
    (draftId: string, payload: CreateAreaPayload) => {
      setIsSavingArea(true)
      setSaveAreaError(null)
      void createArea(payload)
        .then((created) => {
          if (activeDraftIdRef.current !== draftId) return
          discardDraft()
          setSelectedArea(created)
          setAreasReloadTick((t) => t + 1)
          triggerFocusBounds(created.bbox)
        })
        .catch((error) => {
          if (activeDraftIdRef.current !== draftId) return
          setSaveAreaError(error instanceof Error ? error.message : 'Erro ao salvar área.')
        })
        .finally(() => {
          if (activeDraftIdRef.current === draftId || activeDraftIdRef.current === null) {
            setIsSavingArea(false)
          }
        })
    },
    [discardDraft, triggerFocusBounds],
  )

  const handleSaveUpdate = useCallback(
    (draftId: string, id: string, payload: UpdateAreaPayload) => {
      setIsSavingArea(true)
      setSaveAreaError(null)
      void updateArea(id, payload)
        .then((updated) => {
          if (activeDraftIdRef.current !== draftId) return
          discardDraft()
          setSelectedArea(updated)
          setAreasReloadTick((t) => t + 1)
          triggerFocusBounds(updated.bbox)
        })
        .catch((error) => {
          if (activeDraftIdRef.current !== draftId) return
          setSaveAreaError(error instanceof Error ? error.message : 'Erro ao atualizar área.')
        })
        .finally(() => {
          if (activeDraftIdRef.current === draftId || activeDraftIdRef.current === null) {
            setIsSavingArea(false)
          }
        })
    },
    [discardDraft, triggerFocusBounds],
  )

  const handleDeleteArea = useCallback((id: string) => {
    void deleteArea(id)
      .then(() => {
        setSelectedArea((current) => (current?.properties.id === id ? null : current))
        setAreasReloadTick((t) => t + 1)
      })
      .catch((error) => {
        setAreasError(error instanceof Error ? error.message : 'Erro ao excluir área.')
      })
  }, [])

  const handleSelectAreaById = useCallback(
    (areaId: string) => {
      const matched = areasCollection?.features.find((item) => item.properties.id === areaId)
      if (!matched) return
      discardDraft()
      setActiveTab('areas')
      setSelectedArea(matched)
      triggerFocusBounds(matched.bbox)
    },
    [areasCollection, discardDraft, triggerFocusBounds],
  )

  const features = collection?.features ?? []
  const areas = areasCollection?.features ?? []
  const coverageLabel = loadedStates.length > 0 ? loadedStates.join(', ') : null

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
            {coverageLabel ? `Malha Municipal • ${coverageLabel}` : 'Malha Municipal'}
          </span>
        </div>
        <span className="hidden rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-[#d0e3d7] sm:inline-flex">
          GeoJSON • EPSG:4326
        </span>
      </header>

      <main className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside
          aria-label="Painel lateral de exploração territorial"
          className="flex max-h-[44dvh] min-h-0 w-full shrink-0 flex-col border-b border-border bg-background md:h-full md:max-h-none md:w-88 md:border-r md:border-b-0 lg:w-96"
        >
          <div className="grid shrink-0 grid-cols-2 border-b border-border bg-muted/40 p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => switchTab('municipalities')}
              aria-pressed={activeTab === 'municipalities'}
              className={`rounded-md px-2 py-1.5 transition-colors ${
                activeTab === 'municipalities'
                  ? 'bg-background text-primary shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Malha Municipal
            </button>
            <button
              type="button"
              onClick={() => switchTab('areas')}
              aria-pressed={activeTab === 'areas'}
              className={`rounded-md px-2 py-1.5 transition-colors ${
                activeTab === 'areas'
                  ? 'bg-background text-primary shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Áreas e Imóveis{areas.length > 0 ? ` (${areas.length})` : ''}
            </button>
          </div>

          <div className={activeTab === 'municipalities' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
            <MunicipalityPanel
              features={features}
              totalCount={totalCount}
              loadedStates={loadedStates}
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
          </div>

          <div className={activeTab === 'areas' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
            <AreasPanel
              areas={areas}
              originFilter={areasOriginFilter}
              onOriginFilterChange={setAreasOriginFilter}
              searchQuery={areasSearch}
              onSearchChange={setAreasSearch}
              selectedArea={selectedArea}
              onSelectArea={(feature) => {
                discardDraft()
                setSelectedArea(feature)
                triggerFocusBounds(feature.bbox)
              }}
              onClearSelection={() => setSelectedArea(null)}
              onFocusBounds={triggerFocusBounds}
              isLoading={areasLoading}
              errorMessage={areasError}
              onRetry={() => setAreasReloadTick((t) => t + 1)}
              isDrawing={isDrawing}
              drawVertexCount={drawVertices.length}
              onStartDrawing={() => {
                discardDraft()
                setSelectedArea(null)
                setDrawVertices([])
                setIsDrawing(true)
              }}
              onCancelDrawing={() => {
                setIsDrawing(false)
                setDrawVertices([])
              }}
              onFinishDrawing={handleFinishDrawing}
              onUndoVertex={() => setDrawVertices((current) => current.slice(0, -1))}
              onAddCenterVertex={() => setAddCenterVertexNonce((n) => n + 1)}
              onStartImport={handleStartImport}
              draft={draft}
              isSaving={isSavingArea}
              saveError={saveAreaError}
              onCancelDraft={discardDraft}
              onReplaceDraftGeometry={handleReplaceDraftGeometry}
              onStartEdit={(feature) => {
                discardDraft()
                const draftId = nextDraftId()
                activeDraftIdRef.current = draftId
                setDraft({
                  draftId,
                  mode: 'edit',
                  editingId: feature.properties.id,
                  initialOrigin: feature.properties.origin,
                  initialName: feature.properties.name,
                  initialCarCode: feature.properties.carCode,
                  initialSourceName: feature.properties.sourceName,
                  initialNotes: feature.properties.notes,
                  geometry: feature.geometry,
                  geometryChanged: false,
                  preview: {
                    type: 'Feature',
                    bbox: feature.bbox,
                    geometry: feature.geometry,
                    properties: {
                      areaHa: feature.properties.areaHa,
                      areaKm2: feature.properties.areaKm2,
                      centroid: feature.properties.centroid,
                      municipalities: feature.properties.municipalities,
                      coverage: feature.properties.coverage,
                    },
                  },
                  isPreviewLoading: false,
                  previewError: null,
                })
              }}
              onSaveCreate={handleSaveCreate}
              onSaveUpdate={handleSaveUpdate}
              onDeleteArea={handleDeleteArea}
            />
          </div>
        </aside>

        <MapView
          initialCenter={BRAZIL_CENTER}
          initialZoom={BRAZIL_ZOOM}
          locationLabel={coverageLabel ? `Cobertura: ${coverageLabel}` : 'Brasil'}
          styleUrl="https://tiles.openfreemap.org/styles/liberty"
          featureCollection={collection}
          coverageBbox={coverageBbox}
          selectedMunicipality={selectedMunicipality}
          layerVisible={layerVisible}
          focusRequest={focusRequest}
          isLoadingData={isLoading || areasLoading}
          isPointLookupPending={isPointLookupPending}
          pointLookupNote={pointLookupNote}
          onMapClickPoint={handleMapClickPoint}
          onFilterByViewport={setActiveBbox}
          onResetView={handleResetView}
          areasCollection={areasCollection}
          selectedArea={selectedArea}
          areasInteractive={activeTab === 'areas'}
          onSelectArea={handleSelectAreaById}
          isDrawing={isDrawing}
          drawVertices={drawVertices}
          draftGeometry={draft && draft.geometryChanged ? draft.geometry : null}
          addCenterVertexNonce={addCenterVertexNonce}
          onAddDrawVertex={(coord) => setDrawVertices((current) => [...current, coord])}
        />
      </main>
    </div>
  )
}

export default App
