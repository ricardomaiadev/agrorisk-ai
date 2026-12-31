import { Database, Layers3, Settings2, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AiSettingsDialog } from '@/components/ai-settings-dialog'
import { AreasPanel, type DraftState } from '@/components/areas-panel'
import { DatasetsDialog } from '@/components/datasets-dialog'
import { LayersPanel } from '@/components/layers-panel'
import { MapView } from '@/components/map-view'
import { MunicipalityPanel } from '@/components/municipality-panel'
import { RiskAiDialog } from '@/components/risk-ai-dialog'
import { RiskCompareDialog } from '@/components/risk-compare-dialog'
import { RiskPanel, type RiskSubTab } from '@/components/risk-panel'
import { RiskReportDialog } from '@/components/risk-report-dialog'
import {
  createArea,
  deleteArea,
  fetchAreas,
  previewAreaGeometry,
  updateArea,
} from '@/lib/areas-api'
import {
  fetchDatasetEditions,
  fetchDatasetQuality,
  fetchDatasetRuns,
} from '@/lib/datasets-api'
import {
  LayersApiError,
  fetchLayerFeatures,
  fetchLayersCatalog,
} from '@/lib/layers-api'
import { fetchMunicipalities, fetchMunicipalityByPoint } from '@/lib/municipalities-api'
import { queryRiskAnalysis, synthesizeRiskAnalysis } from '@/lib/ai-api'
import {
  activateAiProvider,
  createAiProvider,
  deactivateAiProviders,
  deleteAiProvider,
  discoverAiProviderModels,
  fetchAiProviderCatalog,
  fetchAiProviders,
  testAiProviderConnection,
  updateAiProvider,
} from '@/lib/ai-providers-api'
import {
  compareRiskAnalyses,
  createRiskAnalysis,
  deleteRiskAnalysis,
  downloadRiskReport,
  fetchRiskAnalyses,
  fetchRiskAnalysisById,
  triggerBrowserDownload,
} from '@/lib/reports-api'
import type {
  AreaFeature,
  AreaGeometryInput,
  AreaOrigin,
  AreasFeatureCollection,
  CreateAreaPayload,
  UpdateAreaPayload,
} from '@/types/area'
import type {
  DataQualityResponse,
  DatasetEditionItem,
  DatasetRunItem,
} from '@/types/dataset'
import type {
  LayerCatalogItem,
  LayerFeature,
  LayerId,
  LayerQueryMode,
  LayerRuntimeState,
} from '@/types/layer'
import type {
  BBox,
  MunicipalitiesFeatureCollection,
  MunicipalityFeature,
} from '@/types/municipality'
import type {
  AiCitation,
  AiQueryRequest,
  AiQueryResponse,
  AiSynthesisResponse,
} from '@/types/ai'
import type {
  AiDiscoveredModelsResponse,
  AiProviderCatalogItem,
  AiProviderConfigView,
  AiProviderTestResponse,
  CreateAiProviderPayload,
  UpdateAiProviderPayload,
} from '@/types/ai-provider'
import type {
  RiskAnalysisRecord,
  RiskAnalysisSummaryItem,
  RiskComparisonResponse,
  RiskReportFormat,
} from '@/types/report'
import type { RiskSeverity } from '@/types/risk'

const BRAZIL_CENTER: [number, number] = [-53.2, -14.2]
const BRAZIL_ZOOM = 4

type SidebarTab = 'municipalities' | 'areas' | 'layers' | 'risk'

const DEFAULT_RISK_LAYER_IDS: LayerId[] = [
  'icmbio_ucs_federais',
  'icmbio_embargos',
  'inpe_deter_amz',
]

function createInitialLayerState(): LayerRuntimeState {
  return {
    visible: false,
    loading: false,
    collection: null,
    errorMessage: null,
    unavailable: false,
  }
}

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
  const [allSavedAreas, setAllSavedAreas] = useState<AreaFeature[]>([])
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

  // Socioenvironmental layers (v0.4.0) state
  const [layersCatalog, setLayersCatalog] = useState<LayerCatalogItem[]>([])
  const [layersCatalogLoading, setLayersCatalogLoading] = useState(true)
  const [layersCatalogError, setLayersCatalogError] = useState<string | null>(null)
  const [layersCatalogRetry, setLayersCatalogRetry] = useState(0)
  const [layerStates, setLayerStates] = useState<Record<string, LayerRuntimeState>>({})
  const [layerQueryMode, setLayerQueryMode] = useState<LayerQueryMode>('viewport')
  const [layerAreaId, setLayerAreaId] = useState('')
  const [viewportBbox, setViewportBbox] = useState<BBox | null>(null)
  const [selectedLayerFeature, setSelectedLayerFeature] = useState<LayerFeature | null>(null)

  // Risk analysis engine & history/reports (v0.5.0 / v0.7.0) state
  const [riskSubTab, setRiskSubTab] = useState<RiskSubTab>('analysis')
  const [riskAreaId, setRiskAreaId] = useState('')
  const [riskLayerIds, setRiskLayerIds] = useState<LayerId[]>(DEFAULT_RISK_LAYER_IDS)
  const [riskResult, setRiskResult] = useState<RiskAnalysisRecord | null>(null)
  const [riskLoading, setRiskLoading] = useState(false)
  const [riskError, setRiskError] = useState<string | null>(null)
  const [selectedRiskEvidenceId, setSelectedRiskEvidenceId] = useState<string | null>(null)

  const [historyItems, setHistoryItems] = useState<RiskAnalysisSummaryItem[]>([])
  const [historyTotalCount, setHistoryTotalCount] = useState(0)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [historyAreaFilter, setHistoryAreaFilter] = useState('')
  const [historySeverityFilter, setHistorySeverityFilter] = useState<RiskSeverity | 'all'>('all')
  const [historyReloadTick, setHistoryReloadTick] = useState(0)
  const [loadingSnapshotId, setLoadingSnapshotId] = useState<string | null>(null)
  const [deletingSnapshotId, setDeletingSnapshotId] = useState<string | null>(null)

  const [compareSelection, setCompareSelection] = useState<string[]>([])
  const [compareDialogOpen, setCompareDialogOpen] = useState(false)
  const [compareLoading, setCompareLoading] = useState(false)
  const [compareError, setCompareError] = useState<string | null>(null)
  const [compareResult, setCompareResult] = useState<RiskComparisonResponse | null>(null)

  const [reportDialogOpen, setReportDialogOpen] = useState(false)
  const [reportAnalysis, setReportAnalysis] = useState<RiskAnalysisRecord | null>(null)
  const [reportDownloadingFormat, setReportDownloadingFormat] = useState<RiskReportFormat | null>(null)
  const [reportDownloadError, setReportDownloadError] = useState<string | null>(null)

  // AI assistant (v0.8.0) state
  const [aiDialogOpen, setAiDialogOpen] = useState(false)
  const [aiAnalysis, setAiAnalysis] = useState<RiskAnalysisRecord | null>(null)
  const [aiSynthesis, setAiSynthesis] = useState<AiSynthesisResponse | null>(null)
  const [aiSynthesisLoading, setAiSynthesisLoading] = useState(false)
  const [aiSynthesisError, setAiSynthesisError] = useState<string | null>(null)
  const [aiQueryResult, setAiQueryResult] = useState<AiQueryResponse | null>(null)
  const [aiQueryLoading, setAiQueryLoading] = useState(false)
  const [aiQueryError, setAiQueryError] = useState<string | null>(null)

  // Data engineering & lineage (v0.6.0) dialog state
  const [datasetsDialogOpen, setDatasetsDialogOpen] = useState(false)
  const [datasetsLoading, setDatasetsLoading] = useState(false)
  const [datasetsError, setDatasetsError] = useState<string | null>(null)
  const [datasetEditions, setDatasetEditions] = useState<DatasetEditionItem[]>([])
  const [datasetRuns, setDatasetRuns] = useState<DatasetRunItem[]>([])
  const [datasetQuality, setDatasetQuality] = useState<DataQualityResponse | null>(null)

  // AI provider settings (v0.8.0 Phase A) dialog state
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false)
  const [aiSettingsLoading, setAiSettingsLoading] = useState(false)
  const [aiSettingsSaving, setAiSettingsSaving] = useState(false)
  const [aiSettingsError, setAiSettingsError] = useState<string | null>(null)
  const [aiProviderCatalog, setAiProviderCatalog] = useState<AiProviderCatalogItem[]>([])
  const [aiProviders, setAiProviders] = useState<AiProviderConfigView[]>([])
  const [aiActiveMode, setAiActiveMode] = useState<'llm' | 'deterministic_no_llm'>('deterministic_no_llm')
  const [aiEncryptionMode, setAiEncryptionMode] = useState<'env_key' | 'local_keyfile' | null>(null)
  const [aiTestingProviderId, setAiTestingProviderId] = useState<string | null>(null)
  const [aiDiscoveringProviderId, setAiDiscoveringProviderId] = useState<string | null>(null)
  const [aiLastTestResult, setAiLastTestResult] = useState<AiProviderTestResponse | null>(null)
  const [aiDiscoveredModels, setAiDiscoveredModels] = useState<{
    providerId: string
    data: AiDiscoveredModelsResponse
  } | null>(null)

  const pointLookupAbortRef = useRef<AbortController | null>(null)
  const previewAbortRef = useRef<AbortController | null>(null)
  const layerAbortRefs = useRef<Record<string, AbortController>>({})
  const riskAbortRef = useRef<AbortController | null>(null)
  const historyAbortRef = useRef<AbortController | null>(null)
  const snapshotAbortRef = useRef<AbortController | null>(null)
  const compareAbortRef = useRef<AbortController | null>(null)
  const reportDownloadAbortRef = useRef<AbortController | null>(null)
  const aiSynthesisAbortRef = useRef<AbortController | null>(null)
  const aiQueryAbortRef = useRef<AbortController | null>(null)
  const aiSettingsAbortRef = useRef<AbortController | null>(null)
  const datasetsAbortRef = useRef<AbortController | null>(null)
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
    const controller = new AbortController()
    let active = true

    async function loadAllAreas() {
      try {
        const data = await fetchAreas({}, controller.signal)
        if (!active) return
        setAllSavedAreas(data.features)
        setLayerAreaId((current) => {
          if (current && !data.features.some((item) => item.properties.id === current)) {
            return ''
          }
          return current
        })
        setRiskAreaId((current) => {
          if (current && !data.features.some((item) => item.properties.id === current)) {
            riskAbortRef.current?.abort()
            riskAbortRef.current = null
            setRiskResult(null)
            setRiskError(null)
            setRiskLoading(false)
            setSelectedRiskEvidenceId(null)
            return ''
          }
          return current
        })
      } catch {
        // Keep previous unfiltered AOI options on transient failure
      }
    }

    void loadAllAreas()

    return () => {
      active = false
      controller.abort()
    }
  }, [areasReloadTick])

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    async function loadCatalog() {
      setLayersCatalogLoading(true)
      setLayersCatalogError(null)
      try {
        const layers = await fetchLayersCatalog(controller.signal)
        if (!active) return
        setLayersCatalog(layers)
        setLayerStates((current) => {
          const next = { ...current }
          for (const layer of layers) {
            if (!next[layer.id]) {
              next[layer.id] = createInitialLayerState()
            }
          }
          return next
        })
      } catch (error) {
        if (!active || controller.signal.aborted) return
        setLayersCatalogError(
          error instanceof Error
            ? error.message
            : 'Não foi possível carregar o catálogo de camadas oficiais.',
        )
      } finally {
        if (active) setLayersCatalogLoading(false)
      }
    }

    void loadCatalog()

    return () => {
      active = false
      controller.abort()
    }
  }, [layersCatalogRetry])

  useEffect(() => {
    const controller = new AbortController()
    void fetchAiProviders(controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return
        setAiProviders(res.items)
        setAiActiveMode(res.activeMode)
        setAiEncryptionMode(res.encryptionMode)
      })
      .catch(() => {
        // Ignore silent bootstrap failure (e.g. non-loopback or backend still starting)
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const layerControllers = layerAbortRefs.current
    return () => {
      pointLookupAbortRef.current?.abort()
      previewAbortRef.current?.abort()
      riskAbortRef.current?.abort()
      datasetsAbortRef.current?.abort()
      for (const controller of Object.values(layerControllers)) {
        controller.abort()
      }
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
          if (riskAreaId === id) {
            riskAbortRef.current?.abort()
            riskAbortRef.current = null
            setRiskLoading(false)
            setRiskError(null)
            setRiskResult(null)
            setSelectedRiskEvidenceId(null)
          }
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
    [discardDraft, riskAreaId, triggerFocusBounds],
  )

  const handleDeleteArea = useCallback((id: string) => {
    void deleteArea(id)
      .then(() => {
        setSelectedArea((current) => (current?.properties.id === id ? null : current))
        setLayerAreaId((current) => {
          if (current !== id) return current
          for (const controller of Object.values(layerAbortRefs.current)) {
            controller.abort()
          }
          layerAbortRefs.current = {}
          setLayerStates((states) => {
            const next = { ...states }
            for (const key of Object.keys(next)) {
              next[key] = {
                ...(next[key] ?? createInitialLayerState()),
                loading: false,
                collection: null,
                errorMessage: null,
                unavailable: false,
              }
            }
            return next
          })
          setSelectedLayerFeature(null)
          return ''
        })
        setRiskAreaId((current) => {
          if (current !== id) return current
          riskAbortRef.current?.abort()
          riskAbortRef.current = null
          setRiskResult(null)
          setRiskError(null)
          setRiskLoading(false)
          setSelectedRiskEvidenceId(null)
          return ''
        })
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

  const clearAllLayerResults = useCallback((abortPending = true) => {
    if (abortPending) {
      for (const controller of Object.values(layerAbortRefs.current)) {
        controller.abort()
      }
      layerAbortRefs.current = {}
    }
    setSelectedLayerFeature(null)
    setLayerStates((current) => {
      const next = { ...current }
      for (const key of Object.keys(next)) {
        next[key] = {
          ...(next[key] ?? createInitialLayerState()),
          loading: false,
          collection: null,
          errorMessage: null,
          unavailable: false,
        }
      }
      return next
    })
  }, [])

  const queryLayer = useCallback(
    (layerId: LayerId, overrideMode?: LayerQueryMode, overrideAreaId?: string) => {
      const effectiveMode = overrideMode ?? layerQueryMode
      const effectiveAreaId = overrideAreaId ?? layerAreaId

      layerAbortRefs.current[layerId]?.abort()

      if (effectiveMode === 'area' && !effectiveAreaId) {
        delete layerAbortRefs.current[layerId]
        setSelectedLayerFeature((current) =>
          current?.properties.layerId === layerId ? null : current,
        )
        setLayerStates((current) => ({
          ...current,
          [layerId]: {
            visible: true,
            loading: false,
            collection: null,
            errorMessage: 'Selecione uma área de interesse salva para consultar interseções.',
            unavailable: false,
          },
        }))
        return
      }

      const controller = new AbortController()
      layerAbortRefs.current[layerId] = controller

      const params =
        effectiveMode === 'area'
          ? { areaId: effectiveAreaId }
          : (viewportBbox ?? coverageBbox)
            ? { bbox: (viewportBbox ?? coverageBbox)! }
            : null

      if (!params) {
        setLayerStates((current) => ({
          ...current,
          [layerId]: {
            visible: true,
            loading: false,
            collection: null,
            errorMessage: 'Aguardando enquadramento do mapa para consultar o recorte.',
            unavailable: false,
          },
        }))
        return
      }

      setSelectedLayerFeature((current) =>
        current?.properties.layerId === layerId ? null : current,
      )
      setLayerStates((current) => ({
        ...current,
        [layerId]: {
          ...(current[layerId] ?? createInitialLayerState()),
          visible: true,
          loading: true,
          collection: null,
          errorMessage: null,
          unavailable: false,
        },
      }))

      void fetchLayerFeatures(layerId, params, controller.signal)
        .then((data) => {
          if (controller.signal.aborted) return
          setLayerStates((current) => ({
            ...current,
            [layerId]: {
              visible: true,
              loading: false,
              collection: data,
              errorMessage: null,
              unavailable: false,
            },
          }))
          setSelectedLayerFeature((current) => {
            if (!current || current.properties.layerId !== layerId) return current
            return data.features.find((item) => item.id === current.id) ?? null
          })
        })
        .catch((error) => {
          if (controller.signal.aborted) return
          const isUnavailable =
            error instanceof LayersApiError && error.sourceStatus === 'unavailable'
          setLayerStates((current) => ({
            ...current,
            [layerId]: {
              visible: true,
              loading: false,
              collection: null,
              errorMessage:
                error instanceof Error
                  ? error.message
                  : 'Não foi possível concluir a consulta. Tente novamente.',
              unavailable: isUnavailable,
            },
          }))
          setSelectedLayerFeature((current) =>
            current?.properties.layerId === layerId ? null : current,
          )
        })
        .finally(() => {
          if (layerAbortRefs.current[layerId] === controller) {
            delete layerAbortRefs.current[layerId]
          }
        })
    },
    [layerQueryMode, layerAreaId, viewportBbox, coverageBbox],
  )

  const handleToggleSocioLayer = useCallback(
    (layerId: LayerId) => {
      const currentState = layerStates[layerId]
      if (currentState?.visible) {
        layerAbortRefs.current[layerId]?.abort()
        delete layerAbortRefs.current[layerId]
        setLayerStates((current) => ({
          ...current,
          [layerId]: {
            ...(current[layerId] ?? createInitialLayerState()),
            visible: false,
            loading: false,
          },
        }))
        setSelectedLayerFeature((current) =>
          current?.properties.layerId === layerId ? null : current,
        )
        return
      }
      queryLayer(layerId)
    },
    [layerStates, queryLayer],
  )

  const handleRefreshVisibleLayers = useCallback(() => {
    for (const layer of layersCatalog) {
      if (layerStates[layer.id]?.visible) {
        queryLayer(layer.id)
      }
    }
  }, [layersCatalog, layerStates, queryLayer])

  const handleLayerQueryModeChange = useCallback(
    (nextMode: LayerQueryMode) => {
      clearAllLayerResults(true)
      setLayerQueryMode(nextMode)
      const selectedValid =
        selectedArea && allSavedAreas.some((item) => item.properties.id === selectedArea.properties.id)
          ? selectedArea.properties.id
          : ''
      const fallbackAreaId =
        nextMode === 'area' ? layerAreaId || selectedValid : layerAreaId
      if (nextMode === 'area' && !layerAreaId && fallbackAreaId) {
        setLayerAreaId(fallbackAreaId)
      }
      if (nextMode === 'viewport' || fallbackAreaId) {
        for (const layer of layersCatalog) {
          if (layerStates[layer.id]?.visible) {
            queryLayer(layer.id, nextMode, fallbackAreaId)
          }
        }
      }
    },
    [clearAllLayerResults, layerAreaId, selectedArea, allSavedAreas, layersCatalog, layerStates, queryLayer],
  )

  const handleLayerAreaIdChange = useCallback(
    (nextAreaId: string) => {
      clearAllLayerResults(true)
      setLayerAreaId(nextAreaId)
      if (!nextAreaId) return
      const matched = allSavedAreas.find((item) => item.properties.id === nextAreaId)
      if (matched) {
        triggerFocusBounds(matched.bbox)
      }
      for (const layer of layersCatalog) {
        if (layerStates[layer.id]?.visible) {
          queryLayer(layer.id, 'area', nextAreaId)
        }
      }
    },
    [clearAllLayerResults, allSavedAreas, layersCatalog, layerStates, queryLayer, triggerFocusBounds],
  )

  const handleSelectLayerFeature = useCallback(
    (layerId: LayerId, featureId: string) => {
      const matched = layerStates[layerId]?.collection?.features.find(
        (item) => item.id === featureId,
      )
      if (!matched) return
      setActiveTab('layers')
      setSelectedLayerFeature(matched)
    },
    [layerStates],
  )

  const handleViewportBboxChange = useCallback((bbox: BBox) => {
    setViewportBbox(bbox)
  }, [])

  const HISTORY_PAGE_SIZE = 20

  const loadHistory = useCallback(
    (offset = 0, append = false) => {
      historyAbortRef.current?.abort()
      const controller = new AbortController()
      historyAbortRef.current = controller

      setHistoryLoading(true)
      setHistoryError(null)

      void fetchRiskAnalyses(
        {
          areaId: historyAreaFilter || undefined,
          severity: historySeverityFilter === 'all' ? undefined : historySeverityFilter,
          limit: HISTORY_PAGE_SIZE,
          offset,
        },
        controller.signal,
      )
        .then((response) => {
          if (controller.signal.aborted) return
          setHistoryTotalCount(response.totalCount)
          setHistoryItems((current) => {
            if (!append) return response.items
            const seen = new Set(current.map((item) => item.id))
            return [...current, ...response.items.filter((item) => !seen.has(item.id))]
          })
        })
        .catch((error) => {
          if (controller.signal.aborted) return
          setHistoryError(
            error instanceof Error ? error.message : 'Falha ao carregar o histórico de análises.',
          )
        })
        .finally(() => {
          if (historyAbortRef.current === controller) {
            historyAbortRef.current = null
            setHistoryLoading(false)
          }
        })
    },
    [historyAreaFilter, historySeverityFilter],
  )

  useEffect(() => {
    historyAbortRef.current?.abort()
    const controller = new AbortController()
    historyAbortRef.current = controller
    let active = true

    async function load() {
      setHistoryLoading(true)
      setHistoryError(null)
      try {
        const response = await fetchRiskAnalyses(
          {
            areaId: historyAreaFilter || undefined,
            severity: historySeverityFilter === 'all' ? undefined : historySeverityFilter,
            limit: HISTORY_PAGE_SIZE,
            offset: 0,
          },
          controller.signal,
        )
        if (!active || controller.signal.aborted) return
        setHistoryTotalCount(response.totalCount)
        setHistoryItems(response.items)
      } catch (error) {
        if (!active || controller.signal.aborted) return
        setHistoryError(
          error instanceof Error ? error.message : 'Falha ao carregar o histórico de análises.',
        )
      } finally {
        if (active && historyAbortRef.current === controller) {
          historyAbortRef.current = null
          setHistoryLoading(false)
        }
      }
    }

    void load()

    return () => {
      active = false
      controller.abort()
    }
  }, [historyAreaFilter, historySeverityFilter, historyReloadTick])

  const runRiskAnalysis = useCallback(
    (overrideAreaId?: string, overrideLayerIds?: LayerId[]) => {
      const targetAreaId = overrideAreaId ?? riskAreaId
      const targetLayers = overrideLayerIds ?? riskLayerIds
      if (!targetAreaId || targetLayers.length === 0) return

      riskAbortRef.current?.abort()
      snapshotAbortRef.current?.abort()
      snapshotAbortRef.current = null
      setLoadingSnapshotId(null)
      const controller = new AbortController()
      riskAbortRef.current = controller

      setRiskSubTab('analysis')
      setRiskLoading(true)
      setRiskError(null)
      setReportDownloadError(null)
      setSelectedRiskEvidenceId(null)

      void createRiskAnalysis({ areaId: targetAreaId, layerIds: targetLayers }, controller.signal)
        .then((response) => {
          if (controller.signal.aborted) return
          setRiskResult(response)
          triggerFocusBounds(response.target.bbox)
          setHistoryReloadTick((tick) => tick + 1)
        })
        .catch((error) => {
          if (controller.signal.aborted) return
          setRiskResult(null)
          setRiskError(
            error instanceof Error
              ? error.message
              : 'Falha ao executar análise de risco.',
          )
        })
        .finally(() => {
          if (riskAbortRef.current === controller) {
            riskAbortRef.current = null
            setRiskLoading(false)
          }
        })
    },
    [riskAreaId, riskLayerIds, triggerFocusBounds],
  )

  const handleOpenSnapshot = useCallback(
    (id: string, openReportAfter: boolean) => {
      snapshotAbortRef.current?.abort()
      riskAbortRef.current?.abort()
      riskAbortRef.current = null
      setRiskLoading(false)
      const controller = new AbortController()
      snapshotAbortRef.current = controller

      setLoadingSnapshotId(id)
      setHistoryError(null)
      setReportDownloadError(null)

      void fetchRiskAnalysisById(id, controller.signal)
        .then((record) => {
          if (controller.signal.aborted) return
          if (openReportAfter) {
            setReportAnalysis(record)
            setReportDialogOpen(true)
          } else {
            setRiskResult(record)
            if (record.target.areaId) {
              setRiskAreaId(record.target.areaId)
            }
            setSelectedRiskEvidenceId(null)
            setRiskError(null)
            triggerFocusBounds(record.target.bbox)
            setRiskSubTab('analysis')
          }
        })
        .catch((error) => {
          if (controller.signal.aborted) return
          setHistoryError(
            error instanceof Error ? error.message : 'Falha ao abrir snapshot salvo.',
          )
        })
        .finally(() => {
          if (snapshotAbortRef.current === controller) {
            snapshotAbortRef.current = null
            setLoadingSnapshotId(null)
          }
        })
    },
    [triggerFocusBounds],
  )

  const handleDeleteSnapshot = useCallback((id: string) => {
    historyAbortRef.current?.abort()
    historyAbortRef.current = null
    setDeletingSnapshotId(id)
    setHistoryError(null)

    void deleteRiskAnalysis(id)
      .then(() => {
        setHistoryItems((current) => current.filter((item) => item.id !== id))
        setHistoryTotalCount((count) => Math.max(0, count - 1))
        setCompareSelection((current) => current.filter((itemId) => itemId !== id))
        setReportAnalysis((current) => {
          if (current?.id === id) {
            setReportDialogOpen(false)
            return null
          }
          return current
        })
        setAiAnalysis((current) => {
          if (current?.id === id) {
            aiSynthesisAbortRef.current?.abort()
            aiQueryAbortRef.current?.abort()
            setAiDialogOpen(false)
            return null
          }
          return current
        })
        setRiskResult((current) => {
          if (current?.id === id) {
            setSelectedRiskEvidenceId(null)
            return null
          }
          return current
        })
      })
      .catch((error) => {
        setHistoryError(
          error instanceof Error ? error.message : 'Falha ao excluir snapshot de análise.',
        )
      })
      .finally(() => {
        setDeletingSnapshotId((current) => (current === id ? null : current))
      })
  }, [])

  const handleToggleCompareSelection = useCallback((id: string) => {
    setCompareSelection((current) => {
      if (current.includes(id)) {
        return current.filter((itemId) => itemId !== id)
      }
      if (current.length >= 2) {
        return [current[1], id]
      }
      return [...current, id]
    })
  }, [])

  const executeComparison = useCallback((baseId: string, targetId: string) => {
    compareAbortRef.current?.abort()
    const controller = new AbortController()
    compareAbortRef.current = controller

    setCompareDialogOpen(true)
    setCompareLoading(true)
    setCompareError(null)

    void compareRiskAnalyses(baseId, targetId, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return
        setCompareResult(response)
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        setCompareResult(null)
        setCompareError(
          error instanceof Error ? error.message : 'Falha ao comparar análises selecionadas.',
        )
      })
      .finally(() => {
        if (compareAbortRef.current === controller) {
          compareAbortRef.current = null
          setCompareLoading(false)
        }
      })
  }, [])

  const handleRunCompare = useCallback(() => {
    if (compareSelection.length !== 2) return
    executeComparison(compareSelection[0], compareSelection[1])
  }, [compareSelection, executeComparison])

  const handleSwapComparison = useCallback(() => {
    if (!compareResult) return
    const nextBase = compareResult.target.id
    const nextTarget = compareResult.base.id
    setCompareSelection([nextBase, nextTarget])
    executeComparison(nextBase, nextTarget)
  }, [compareResult, executeComparison])

  const handleCloseCompareDialog = useCallback(() => {
    compareAbortRef.current?.abort()
    compareAbortRef.current = null
    setCompareLoading(false)
    setCompareDialogOpen(false)
  }, [])

  const handleDownloadReport = useCallback((id: string, format: RiskReportFormat) => {
    reportDownloadAbortRef.current?.abort()
    const controller = new AbortController()
    reportDownloadAbortRef.current = controller

    setReportDownloadingFormat(format)
    setReportDownloadError(null)

    void downloadRiskReport(id, format, controller.signal)
      .then(({ blob, filename }) => {
        if (controller.signal.aborted) return
        triggerBrowserDownload(blob, filename)
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        setReportDownloadError(
          error instanceof Error ? error.message : 'Falha ao exportar relatório.',
        )
      })
      .finally(() => {
        if (reportDownloadAbortRef.current === controller) {
          reportDownloadAbortRef.current = null
          setReportDownloadingFormat(null)
        }
      })
  }, [])

  const handleCloseReportDialog = useCallback(() => {
    reportDownloadAbortRef.current?.abort()
    reportDownloadAbortRef.current = null
    setReportDownloadingFormat(null)
    setReportDialogOpen(false)
    setReportAnalysis(null)
  }, [])

  const runAiSynthesis = useCallback((analysisId: string) => {
    aiSynthesisAbortRef.current?.abort()
    const controller = new AbortController()
    aiSynthesisAbortRef.current = controller

    setAiSynthesisLoading(true)
    setAiSynthesisError(null)

    void synthesizeRiskAnalysis({ analysisId }, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return
        setAiSynthesis(response)
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        setAiSynthesis(null)
        setAiSynthesisError(
          error instanceof Error ? error.message : 'Falha ao gerar síntese executiva de IA.',
        )
      })
      .finally(() => {
        if (aiSynthesisAbortRef.current === controller) {
          aiSynthesisAbortRef.current = null
          setAiSynthesisLoading(false)
        }
      })
  }, [])

  const openAiForRecord = useCallback(
    (record: RiskAnalysisRecord) => {
      aiQueryAbortRef.current?.abort()
      aiQueryAbortRef.current = null
      setAiAnalysis(record)
      setAiSynthesis(null)
      setAiSynthesisError(null)
      setAiQueryResult(null)
      setAiQueryLoading(false)
      setAiQueryError(null)
      setAiDialogOpen(true)
      runAiSynthesis(record.id)
    },
    [runAiSynthesis],
  )

  const handleOpenAiGeneral = useCallback(() => {
    aiSynthesisAbortRef.current?.abort()
    aiSynthesisAbortRef.current = null
    aiQueryAbortRef.current?.abort()
    aiQueryAbortRef.current = null
    setAiAnalysis(null)
    setAiSynthesis(null)
    setAiSynthesisLoading(false)
    setAiSynthesisError(null)
    setAiQueryResult(null)
    setAiQueryLoading(false)
    setAiQueryError(null)
    setAiDialogOpen(true)
  }, [])

  const handleOpenAiForCurrentResult = useCallback(() => {
    if (!riskResult) return
    openAiForRecord(riskResult)
  }, [riskResult, openAiForRecord])

  const handleOpenAiForSnapshot = useCallback(
    (id: string) => {
      if (riskResult?.id === id) {
        openAiForRecord(riskResult)
        return
      }
      snapshotAbortRef.current?.abort()
      const controller = new AbortController()
      snapshotAbortRef.current = controller
      setLoadingSnapshotId(id)
      setHistoryError(null)

      void fetchRiskAnalysisById(id, controller.signal)
        .then((record) => {
          if (controller.signal.aborted) return
          openAiForRecord(record)
        })
        .catch((error) => {
          if (controller.signal.aborted) return
          setHistoryError(
            error instanceof Error ? error.message : 'Falha ao abrir snapshot para a IA.',
          )
        })
        .finally(() => {
          if (snapshotAbortRef.current === controller) {
            snapshotAbortRef.current = null
            setLoadingSnapshotId(null)
          }
        })
    },
    [riskResult, openAiForRecord],
  )

  const handleCloseAiDialog = useCallback(() => {
    aiSynthesisAbortRef.current?.abort()
    aiSynthesisAbortRef.current = null
    aiQueryAbortRef.current?.abort()
    aiQueryAbortRef.current = null
    setAiSynthesisLoading(false)
    setAiQueryLoading(false)
    setAiDialogOpen(false)
    setAiAnalysis(null)
  }, [])

  const handleRunAiQuery = useCallback(
    (payload: Omit<AiQueryRequest, 'analysisId'>) => {
      if (!aiAnalysis) return
      aiQueryAbortRef.current?.abort()
      const controller = new AbortController()
      aiQueryAbortRef.current = controller

      setAiQueryLoading(true)
      setAiQueryError(null)

      void queryRiskAnalysis({ ...payload, analysisId: aiAnalysis.id }, controller.signal)
        .then((response) => {
          if (controller.signal.aborted) return
          setAiQueryResult(response)
        })
        .catch((error) => {
          if (controller.signal.aborted) return
          setAiQueryResult(null)
          setAiQueryError(
            error instanceof Error ? error.message : 'Falha ao executar consulta guiada.',
          )
        })
        .finally(() => {
          if (aiQueryAbortRef.current === controller) {
            aiQueryAbortRef.current = null
            setAiQueryLoading(false)
          }
        })
    },
    [aiAnalysis],
  )

  const handleFocusAiCitation = useCallback(
    (citation: AiCitation) => {
      const targetRecord = aiAnalysis
      const evidenceMatchesCurrent =
        Boolean(
          targetRecord &&
            citation.evidenceId &&
            targetRecord.evidences.features.some(
              (feature) => feature.properties.evidenceId === citation.evidenceId,
            ),
        )
      handleCloseAiDialog()
      if (targetRecord && (evidenceMatchesCurrent || !citation.evidenceId)) {
        riskAbortRef.current?.abort()
        riskAbortRef.current = null
        snapshotAbortRef.current?.abort()
        snapshotAbortRef.current = null
        setRiskLoading(false)
        setLoadingSnapshotId(null)
        setActiveTab('risk')
        setRiskSubTab('analysis')
        setRiskResult(targetRecord)
        if (targetRecord.target.areaId) {
          setRiskAreaId(targetRecord.target.areaId)
        }
        setRiskError(null)
        if (citation.evidenceId && evidenceMatchesCurrent) {
          setSelectedRiskEvidenceId(citation.evidenceId)
        }
      }
      if (citation.bbox) {
        triggerFocusBounds(citation.bbox)
      }
    },
    [aiAnalysis, handleCloseAiDialog, triggerFocusBounds],
  )

  const handlePersistedAnalysisCreated = useCallback(() => {
    setHistoryReloadTick((tick) => tick + 1)
  }, [])

  const handleRiskAreaIdChange = useCallback((nextAreaId: string) => {
    riskAbortRef.current?.abort()
    riskAbortRef.current = null
    setRiskAreaId(nextAreaId)
    setRiskLoading(false)
    setRiskError(null)
    setRiskResult(null)
    setSelectedRiskEvidenceId(null)
  }, [])

  const handleToggleRiskLayerId = useCallback((layerId: LayerId) => {
    riskAbortRef.current?.abort()
    riskAbortRef.current = null
    setRiskLoading(false)
    setRiskError(null)
    setRiskResult(null)
    setSelectedRiskEvidenceId(null)
    setRiskLayerIds((current) =>
      current.includes(layerId)
        ? current.filter((item) => item !== layerId)
        : [...current, layerId],
    )
  }, [])

  const handleAnalyzeAreaFromAreasTab = useCallback(
    (area: AreaFeature) => {
      setActiveTab('risk')
      setRiskAreaId(area.properties.id)
      setRiskResult(null)
      setRiskError(null)
      setSelectedRiskEvidenceId(null)
      const effectiveLayers = riskLayerIds.length > 0 ? riskLayerIds : DEFAULT_RISK_LAYER_IDS
      if (riskLayerIds.length === 0) {
        setRiskLayerIds(DEFAULT_RISK_LAYER_IDS)
      }
      runRiskAnalysis(area.properties.id, effectiveLayers)
    },
    [riskLayerIds, runRiskAnalysis],
  )

  const handleSelectRiskEvidenceById = useCallback(
    (evidenceId: string) => {
      const matched = riskResult?.evidences.features.find(
        (feature) => feature.properties.evidenceId === evidenceId,
      )
      if (!matched) return
      setActiveTab('risk')
      setSelectedRiskEvidenceId(evidenceId)
      triggerFocusBounds(matched.bbox)
    },
    [riskResult, triggerFocusBounds],
  )

  const loadDatasetsOverview = useCallback(() => {
    datasetsAbortRef.current?.abort()
    const controller = new AbortController()
    datasetsAbortRef.current = controller

    setDatasetsLoading(true)
    setDatasetsError(null)

    void Promise.all([
      fetchDatasetEditions(controller.signal),
      fetchDatasetRuns(20, controller.signal),
      fetchDatasetQuality(controller.signal),
    ])
      .then(([editionsRes, runsRes, qualityRes]) => {
        if (controller.signal.aborted) return
        setDatasetEditions(editionsRes.editions)
        setDatasetRuns(runsRes.runs)
        setDatasetQuality(qualityRes)
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        controller.abort()
        setDatasetsError(
          error instanceof Error
            ? error.message
            : 'Falha ao consultar linhagem e qualidade dos dados.',
        )
      })
      .finally(() => {
        if (datasetsAbortRef.current === controller) {
          datasetsAbortRef.current = null
          setDatasetsLoading(false)
        }
      })
  }, [])

  const handleOpenDatasetsDialog = useCallback(() => {
    setDatasetsDialogOpen(true)
    loadDatasetsOverview()
  }, [loadDatasetsOverview])

  const handleCloseDatasetsDialog = useCallback(() => {
    datasetsAbortRef.current?.abort()
    datasetsAbortRef.current = null
    setDatasetsLoading(false)
    setDatasetsDialogOpen(false)
  }, [])

  const loadAiSettings = useCallback(() => {
    aiSettingsAbortRef.current?.abort()
    const controller = new AbortController()
    aiSettingsAbortRef.current = controller

    setAiSettingsLoading(true)
    setAiSettingsError(null)

    void Promise.all([
      fetchAiProviderCatalog(controller.signal),
      fetchAiProviders(controller.signal),
    ])
      .then(([catalogRes, providersRes]) => {
        if (controller.signal.aborted) return
        setAiProviderCatalog(catalogRes)
        setAiProviders(providersRes.items)
        setAiActiveMode(providersRes.activeMode)
        setAiEncryptionMode(providersRes.encryptionMode)
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        controller.abort()
        setAiSettingsError(
          error instanceof Error
            ? error.message
            : 'Falha ao carregar configurações de provedores de IA.',
        )
      })
      .finally(() => {
        if (aiSettingsAbortRef.current === controller) {
          aiSettingsAbortRef.current = null
          setAiSettingsLoading(false)
        }
      })
  }, [])

  const handleOpenAiSettings = useCallback(() => {
    setAiLastTestResult(null)
    setAiSettingsOpen(true)
    loadAiSettings()
  }, [loadAiSettings])

  const handleCloseAiSettings = useCallback(() => {
    aiSettingsAbortRef.current?.abort()
    aiSettingsAbortRef.current = null
    setAiSettingsLoading(false)
    setAiSettingsOpen(false)
  }, [])

  const handleCreateAiProvider = useCallback(
    async (payload: CreateAiProviderPayload): Promise<boolean> => {
      setAiSettingsSaving(true)
      setAiSettingsError(null)
      try {
        await createAiProvider(payload)
        loadAiSettings()
        return true
      } catch (error) {
        setAiSettingsError(
          error instanceof Error ? error.message : 'Falha ao cadastrar provedor de IA.',
        )
        return false
      } finally {
        setAiSettingsSaving(false)
      }
    },
    [loadAiSettings],
  )

  const handleUpdateAiProvider = useCallback(
    async (id: string, payload: UpdateAiProviderPayload): Promise<boolean> => {
      setAiSettingsSaving(true)
      setAiSettingsError(null)
      try {
        await updateAiProvider(id, payload)
        setAiLastTestResult((current) => (current?.provider.id === id ? null : current))
        loadAiSettings()
        return true
      } catch (error) {
        setAiSettingsError(
          error instanceof Error ? error.message : 'Falha ao atualizar provedor de IA.',
        )
        return false
      } finally {
        setAiSettingsSaving(false)
      }
    },
    [loadAiSettings],
  )

  const handleDeleteAiProvider = useCallback(
    (id: string) => {
      setAiSettingsError(null)
      void deleteAiProvider(id)
        .then(() => {
          setAiLastTestResult((current) => (current?.provider.id === id ? null : current))
          loadAiSettings()
        })
        .catch((error) => {
          setAiSettingsError(
            error instanceof Error ? error.message : 'Falha ao remover provedor de IA.',
          )
        })
    },
    [loadAiSettings],
  )

  const handleActivateAiProvider = useCallback(
    (id: string) => {
      setAiSettingsError(null)
      void activateAiProvider(id)
        .then(() => loadAiSettings())
        .catch((error) => {
          setAiSettingsError(
            error instanceof Error ? error.message : 'Falha ao ativar provedor de IA.',
          )
        })
    },
    [loadAiSettings],
  )

  const handleDeactivateAiProviders = useCallback(() => {
    setAiSettingsError(null)
    void deactivateAiProviders()
      .then((res) => {
        setAiProviders(res.items)
        setAiActiveMode(res.activeMode)
        setAiEncryptionMode(res.encryptionMode)
      })
      .catch((error) => {
        setAiSettingsError(
          error instanceof Error ? error.message : 'Falha ao alternar para modo sem LLM.',
        )
      })
  }, [])

  const handleTestAiProvider = useCallback(
    (id: string) => {
      setAiTestingProviderId(id)
      setAiSettingsError(null)
      setAiLastTestResult(null)
      void testAiProviderConnection(id)
        .then((res) => {
          setAiLastTestResult(res)
          setAiProviders((current) =>
            current.map((item) => (item.id === res.provider.id ? res.provider : item)),
          )
        })
        .catch((error) => {
          setAiSettingsError(
            error instanceof Error ? error.message : 'Falha ao testar conexão com o provedor.',
          )
        })
        .finally(() => {
          setAiTestingProviderId((current) => (current === id ? null : current))
        })
    },
    [],
  )

  const handleDiscoverAiModels = useCallback((id: string) => {
    setAiDiscoveringProviderId(id)
    setAiSettingsError(null)
    void discoverAiProviderModels(id)
      .then((data) => {
        setAiDiscoveredModels({ providerId: id, data })
      })
      .catch((error) => {
        setAiSettingsError(
          error instanceof Error ? error.message : 'Falha ao listar modelos do provedor.',
        )
      })
      .finally(() => {
        setAiDiscoveringProviderId((current) => (current === id ? null : current))
      })
  }, [])

  const features = collection?.features ?? []
  const areas = areasCollection?.features ?? []
  const activeSocioLayersCount = layersCatalog.filter((layer) => layerStates[layer.id]?.visible).length
  const anySocioLayerLoading = layersCatalog.some((layer) => layerStates[layer.id]?.loading)
  const coverageLabel = loadedStates.length > 0 ? loadedStates.join(', ') : null

  return (
    <div className="flex h-dvh min-h-80 flex-col">
      <div
        className={`flex min-h-0 flex-1 flex-col ${reportDialogOpen ? 'print-hide-when-report-open' : ''}`}
      >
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
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleOpenAiGeneral}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/25 bg-white/10 px-2.5 text-xs font-medium text-white transition-colors hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none"
            aria-label="Abrir assistente conversacional de IA"
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Assistente IA</span>
          </button>
          <button
            type="button"
            onClick={handleOpenAiSettings}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/25 bg-white/10 px-2.5 text-xs font-medium text-white transition-colors hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none"
            aria-label="Abrir configuração de provedores de IA"
          >
            <Settings2 className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Config. IA</span>
          </button>
          <button
            type="button"
            onClick={handleOpenDatasetsDialog}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/25 bg-white/10 px-2.5 text-xs font-medium text-white transition-colors hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none"
            aria-label="Abrir dados, linhagem e qualidade"
          >
            <Database className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Linhagem</span>
          </button>
          <span className="hidden rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-[#d0e3d7] md:inline-flex">
            GeoJSON • EPSG:4326
          </span>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside
          aria-label="Painel lateral de exploração territorial"
          className="flex max-h-[44dvh] min-h-0 w-full shrink-0 flex-col border-b border-border bg-background md:h-full md:max-h-none md:w-88 md:border-r md:border-b-0 lg:w-96"
        >
          <div className="grid shrink-0 grid-cols-4 border-b border-border bg-muted/40 p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => switchTab('municipalities')}
              aria-pressed={activeTab === 'municipalities'}
              className={`rounded-md px-1 py-1.5 transition-colors ${
                activeTab === 'municipalities'
                  ? 'bg-background text-primary shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Municípios
            </button>
            <button
              type="button"
              onClick={() => switchTab('areas')}
              aria-pressed={activeTab === 'areas'}
              className={`rounded-md px-1 py-1.5 transition-colors ${
                activeTab === 'areas'
                  ? 'bg-background text-primary shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Áreas{areas.length > 0 ? ` (${areas.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => switchTab('layers')}
              aria-pressed={activeTab === 'layers'}
              className={`rounded-md px-1 py-1.5 transition-colors ${
                activeTab === 'layers'
                  ? 'bg-background text-primary shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Camadas{activeSocioLayersCount > 0 ? ` (${activeSocioLayersCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => switchTab('risk')}
              aria-pressed={activeTab === 'risk'}
              className={`rounded-md px-1 py-1.5 transition-colors ${
                activeTab === 'risk'
                  ? 'bg-background text-primary shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Risco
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
              onAnalyzeAreaRisk={handleAnalyzeAreaFromAreasTab}
            />
          </div>

          <div className={activeTab === 'layers' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
            <LayersPanel
              catalog={layersCatalog}
              catalogLoading={layersCatalogLoading}
              catalogError={layersCatalogError}
              onRetryCatalog={() => setLayersCatalogRetry((n) => n + 1)}
              layerStates={layerStates}
              onToggleLayer={handleToggleSocioLayer}
              onRetryLayer={(layerId) => queryLayer(layerId)}
              onRefreshVisibleLayers={handleRefreshVisibleLayers}
              queryMode={layerQueryMode}
              onQueryModeChange={handleLayerQueryModeChange}
              selectedQueryAreaId={layerAreaId}
              onSelectedQueryAreaIdChange={handleLayerAreaIdChange}
              savedAreas={allSavedAreas}
              currentViewportBbox={viewportBbox}
              selectedFeature={selectedLayerFeature}
              onSelectFeature={(feature) => setSelectedLayerFeature(feature)}
              onClearSelectedFeature={() => setSelectedLayerFeature(null)}
            />
          </div>

          <div className={activeTab === 'risk' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
            <RiskPanel
              subTab={riskSubTab}
              onSubTabChange={setRiskSubTab}
              savedAreas={allSavedAreas}
              catalog={layersCatalog}
              selectedAreaId={riskAreaId}
              onSelectedAreaIdChange={handleRiskAreaIdChange}
              selectedLayerIds={riskLayerIds}
              onToggleLayerId={handleToggleRiskLayerId}
              onRunAnalysis={() => runRiskAnalysis()}
              isLoading={riskLoading}
              errorMessage={riskError}
              result={riskResult}
              selectedEvidenceId={selectedRiskEvidenceId}
              onSelectEvidence={(evidence) => {
                setSelectedRiskEvidenceId(evidence.properties.evidenceId)
                triggerFocusBounds(evidence.bbox)
              }}
              onClearSelectedEvidence={() => setSelectedRiskEvidenceId(null)}
              onFocusBounds={triggerFocusBounds}
              onOpenReport={() => {
                setReportDownloadError(null)
                setReportAnalysis(riskResult)
                setReportDialogOpen(true)
              }}
              onOpenAiAssistant={handleOpenAiForCurrentResult}
              onDownloadReport={handleDownloadReport}
              downloadingFormat={reportDownloadingFormat}
              reportDownloadError={reportDownloadError}
              historyItems={historyItems}
              historyTotalCount={historyTotalCount}
              historyLoading={historyLoading}
              historyError={historyError}
              historyAreaFilter={historyAreaFilter}
              onHistoryAreaFilterChange={setHistoryAreaFilter}
              historySeverityFilter={historySeverityFilter}
              onHistorySeverityFilterChange={setHistorySeverityFilter}
              onRefreshHistory={() => loadHistory(0, false)}
              onLoadMoreHistory={() => {
                if (historyItems.length <= 10000) {
                  loadHistory(historyItems.length, true)
                }
              }}
              onOpenSnapshot={handleOpenSnapshot}
              onOpenAiForSnapshot={handleOpenAiForSnapshot}
              loadingSnapshotId={loadingSnapshotId}
              onDeleteSnapshot={handleDeleteSnapshot}
              deletingSnapshotId={deletingSnapshotId}
              compareSelection={compareSelection}
              onToggleCompareSelection={handleToggleCompareSelection}
              onClearCompareSelection={() => setCompareSelection([])}
              onRunCompare={handleRunCompare}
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
          isLoadingData={isLoading || areasLoading || anySocioLayerLoading || riskLoading}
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
          socioLayersCatalog={layersCatalog}
          socioLayerStates={layerStates}
          selectedLayerFeature={selectedLayerFeature}
          layersInteractive={activeTab === 'layers'}
          onSelectLayerFeature={handleSelectLayerFeature}
          onViewportBboxChange={handleViewportBboxChange}
          riskEvidences={activeTab === 'risk' ? (riskResult?.evidences ?? null) : null}
          selectedRiskEvidenceId={selectedRiskEvidenceId}
          riskInteractive={activeTab === 'risk'}
          onSelectRiskEvidence={handleSelectRiskEvidenceById}
        />
      </main>
      </div>

      <DatasetsDialog
        open={datasetsDialogOpen}
        loading={datasetsLoading}
        errorMessage={datasetsError}
        editions={datasetEditions}
        runs={datasetRuns}
        quality={datasetQuality}
        onClose={handleCloseDatasetsDialog}
        onRefresh={loadDatasetsOverview}
      />

      <RiskReportDialog
        open={reportDialogOpen}
        analysis={reportAnalysis}
        downloadingFormat={reportDownloadingFormat}
        downloadError={reportDownloadError}
        onClose={handleCloseReportDialog}
        onDownload={(format) => {
          if (reportAnalysis) handleDownloadReport(reportAnalysis.id, format)
        }}
      />

      <RiskCompareDialog
        open={compareDialogOpen}
        loading={compareLoading}
        errorMessage={compareError}
        comparison={compareResult}
        onClose={handleCloseCompareDialog}
        onSwap={handleSwapComparison}
      />

      <RiskAiDialog
        open={aiDialogOpen}
        analysis={aiAnalysis}
        savedAreas={allSavedAreas}
        otherSnapshots={historyItems.filter((item) => item.id !== aiAnalysis?.id)}
        activeMode={aiActiveMode}
        activeProvider={aiProviders.find((item) => item.isActive) ?? null}
        synthesis={aiSynthesis}
        synthesisLoading={aiSynthesisLoading}
        synthesisError={aiSynthesisError}
        queryResult={aiQueryResult}
        queryLoading={aiQueryLoading}
        queryError={aiQueryError}
        onClose={handleCloseAiDialog}
        onOpenSettings={handleOpenAiSettings}
        onRefreshSynthesis={() => {
          if (aiAnalysis) runAiSynthesis(aiAnalysis.id)
        }}
        onRunQuery={handleRunAiQuery}
        onFocusCitation={handleFocusAiCitation}
        onPersistedAnalysisCreated={handlePersistedAnalysisCreated}
      />

      <AiSettingsDialog
        open={aiSettingsOpen}
        loading={aiSettingsLoading}
        saving={aiSettingsSaving}
        errorMessage={aiSettingsError}
        activeMode={aiActiveMode}
        encryptionMode={aiEncryptionMode}
        catalog={aiProviderCatalog}
        providers={aiProviders}
        testingProviderId={aiTestingProviderId}
        discoveringProviderId={aiDiscoveringProviderId}
        lastTestResult={aiLastTestResult}
        discoveredModels={aiDiscoveredModels}
        onClose={handleCloseAiSettings}
        onRefresh={loadAiSettings}
        onCreate={handleCreateAiProvider}
        onUpdate={handleUpdateAiProvider}
        onDelete={handleDeleteAiProvider}
        onActivate={handleActivateAiProvider}
        onDeactivateAll={handleDeactivateAiProviders}
        onTest={handleTestAiProvider}
        onDiscoverModels={handleDiscoverAiModels}
      />
    </div>
  )
}

export default App
