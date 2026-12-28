import { Crosshair, Filter, Loader2, MapPin, RotateCcw } from 'lucide-react'
import type {
  GeoJSONSource,
  LngLat,
  Map as LibreMap,
  MapLayerMouseEvent,
  MapMouseEvent,
} from 'maplibre-gl'
import maplibre from 'maplibre-gl/dist/maplibre-gl-csp.js'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-csp-worker.js?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type {
  AreaFeature,
  AreaGeometryInput,
  AreasFeatureCollection,
} from '@/types/area'
import type {
  LayerCatalogItem,
  LayerFeature,
  LayerFeaturesCollection,
  LayerId,
  LayerRuntimeState,
} from '@/types/layer'
import type {
  BBox,
  MunicipalitiesFeatureCollection,
  MunicipalityFeature,
} from '@/types/municipality'
import type { RiskEvidenceCollection } from '@/types/risk'

maplibre.setWorkerUrl(workerUrl)

const SOURCE_ID = 'municipalities'
const FILL_LAYER_ID = 'municipalities-fill'
const OUTLINE_LAYER_ID = 'municipalities-outline'

const AREAS_SOURCE_ID = 'areas'
const AREAS_FILL_LAYER_ID = 'areas-fill'
const AREAS_OUTLINE_LAYER_ID = 'areas-outline'

const DRAW_SOURCE_ID = 'draw-preview'
const DRAW_FILL_LAYER_ID = 'draw-preview-fill'
const DRAW_LINE_LAYER_ID = 'draw-preview-line'
const DRAW_POINTS_LAYER_ID = 'draw-preview-points'

const EMPTY_AREAS_COLLECTION: AreasFeatureCollection = {
  type: 'FeatureCollection',
  metadata: {
    crs: 'EPSG:4326',
    count: 0,
    filters: {
      origin: null,
      q: null,
      bbox: null,
    },
  },
  features: [],
}

const EMPTY_DRAW_COLLECTION = {
  type: 'FeatureCollection' as const,
  features: [],
}

const EMPTY_SOCIO_COLLECTION = {
  type: 'FeatureCollection' as const,
  features: [],
}

const RISK_SOURCE_ID = 'risk-intersections'
const RISK_FILL_LAYER_ID = 'risk-intersections-fill'
const RISK_OUTLINE_LAYER_ID = 'risk-intersections-outline'

const EMPTY_RISK_COLLECTION = {
  type: 'FeatureCollection' as const,
  features: [],
}

function socioSourceId(layerId: LayerId): string {
  return `socio-${layerId}`
}

function socioFillLayerId(layerId: LayerId): string {
  return `socio-${layerId}-fill`
}

function socioOutlineLayerId(layerId: LayerId): string {
  return `socio-${layerId}-outline`
}

function buildDrawGeoJson(
  vertices: [number, number][],
  draftGeometry: AreaGeometryInput | null,
) {
  if (draftGeometry) {
    return {
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          properties: {},
          geometry: draftGeometry,
        },
      ],
    }
  }
  if (vertices.length === 0) return EMPTY_DRAW_COLLECTION

  const features: Array<{
    type: 'Feature'
    properties: Record<string, never>
    geometry:
      | { type: 'Point'; coordinates: [number, number] }
      | { type: 'LineString'; coordinates: [number, number][] }
      | { type: 'Polygon'; coordinates: [number, number][][] }
  }> = vertices.map((coord) => ({
    type: 'Feature',
    properties: {},
    geometry: { type: 'Point', coordinates: coord },
  }))

  if (vertices.length >= 2) {
    features.push({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: vertices },
    })
  }
  if (vertices.length >= 3) {
    features.push({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [[...vertices, vertices[0]!]],
      },
    })
  }

  return { type: 'FeatureCollection' as const, features }
}

const EMPTY_FEATURE_COLLECTION: MunicipalitiesFeatureCollection = {
  type: 'FeatureCollection',
  metadata: {
    crs: 'EPSG:4326',
    count: 0,
    sourceYear: null,
    filters: {
      state: null,
      year: null,
      q: null,
      bbox: null,
      point: null,
      simplify: 0,
    },
  },
  features: [],
}

const coordinateFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 5,
  maximumFractionDigits: 5,
})

const areaFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

type GeoJsonInput = Parameters<GeoJSONSource['setData']>[0]

type HoveredInfo = {
  ibgeCode: string
  name: string
  stateAbbr: string
  areaKm2: number | null
}

type MapViewProps = {
  initialCenter: [longitude: number, latitude: number]
  initialZoom: number
  locationLabel: string
  styleUrl: string
  featureCollection: MunicipalitiesFeatureCollection | null
  coverageBbox: BBox | null
  selectedMunicipality: MunicipalityFeature | null
  layerVisible: boolean
  focusRequest: { bbox: BBox; nonce: number } | null
  isLoadingData: boolean
  isPointLookupPending: boolean
  pointLookupNote: string | null
  onMapClickPoint: (lng: number, lat: number, renderedIbgeCode: string | null) => void
  onFilterByViewport: (bbox: BBox) => void
  onResetView: () => void
  areasCollection: AreasFeatureCollection | null
  selectedArea: AreaFeature | null
  areasInteractive: boolean
  onSelectArea: (areaId: string) => void
  isDrawing: boolean
  drawVertices: [number, number][]
  draftGeometry: AreaGeometryInput | null
  addCenterVertexNonce: number
  onAddDrawVertex: (coord: [number, number]) => void
  socioLayersCatalog: LayerCatalogItem[]
  socioLayerStates: Record<string, LayerRuntimeState>
  selectedLayerFeature: LayerFeature | null
  layersInteractive: boolean
  onSelectLayerFeature: (layerId: LayerId, featureId: string) => void
  onViewportBboxChange: (bbox: BBox) => void
  riskEvidences: RiskEvidenceCollection | null
  selectedRiskEvidenceId: string | null
  riskInteractive: boolean
  onSelectRiskEvidence: (evidenceId: string) => void
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function setLayerVisibility(instance: LibreMap, visible: boolean) {
  const visibility = visible ? 'visible' : 'none'
  if (instance.getLayer(FILL_LAYER_ID)) {
    instance.setLayoutProperty(FILL_LAYER_ID, 'visibility', visibility)
  }
  if (instance.getLayer(OUTLINE_LAYER_ID)) {
    instance.setLayoutProperty(OUTLINE_LAYER_ID, 'visibility', visibility)
  }
}

export function MapView({
  initialCenter,
  initialZoom,
  locationLabel,
  styleUrl,
  featureCollection,
  coverageBbox,
  selectedMunicipality,
  layerVisible,
  focusRequest,
  isLoadingData,
  isPointLookupPending,
  pointLookupNote,
  onMapClickPoint,
  onFilterByViewport,
  onResetView,
  areasCollection,
  selectedArea,
  areasInteractive,
  onSelectArea,
  isDrawing,
  drawVertices,
  draftGeometry,
  addCenterVertexNonce,
  onAddDrawVertex,
  socioLayersCatalog,
  socioLayerStates,
  selectedLayerFeature,
  layersInteractive,
  onSelectLayerFeature,
  onViewportBboxChange,
  riskEvidences,
  selectedRiskEvidenceId,
  riskInteractive,
  onSelectRiskEvidence,
}: MapViewProps) {
  const [longitude, latitude] = initialCenter
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<LibreMap | null>(null)
  const styleReady = useRef(false)
  const hoveredIdRef = useRef<string | null>(null)
  const selectedIdRef = useRef<string | null>(null)
  const selectedAreaIdRef = useRef<string | null>(null)
  const latestDataRef = useRef<MunicipalitiesFeatureCollection>(
    featureCollection ?? EMPTY_FEATURE_COLLECTION,
  )
  const latestAreasRef = useRef<AreasFeatureCollection>(
    areasCollection ?? EMPTY_AREAS_COLLECTION,
  )
  const latestSelectedAreaIdRef = useRef<string | null>(selectedArea?.properties.id ?? null)
  const latestVisibleRef = useRef(layerVisible)
  const latestSelectedIdRef = useRef<string | null>(
    selectedMunicipality?.properties.ibgeCode ?? null,
  )
  const latestDrawRef = useRef(buildDrawGeoJson(drawVertices, draftGeometry))
  const isDrawingRef = useRef(isDrawing)
  const areasInteractiveRef = useRef(areasInteractive)
  const layersInteractiveRef = useRef(layersInteractive)
  const socioCatalogRef = useRef(socioLayersCatalog)
  const socioStatesRef = useRef(socioLayerStates)
  const selectedLayerFeatureRef = useRef(selectedLayerFeature)
  const riskEvidencesRef = useRef<RiskEvidenceCollection | typeof EMPTY_RISK_COLLECTION>(
    riskEvidences ?? EMPTY_RISK_COLLECTION,
  )
  const selectedRiskEvidenceIdRef = useRef<string>(selectedRiskEvidenceId ?? '')
  const riskInteractiveRef = useRef(riskInteractive)
  const onMapClickPointRef = useRef(onMapClickPoint)
  const onSelectAreaRef = useRef(onSelectArea)
  const onAddDrawVertexRef = useRef(onAddDrawVertex)
  const onSelectLayerFeatureRef = useRef(onSelectLayerFeature)
  const onViewportBboxChangeRef = useRef(onViewportBboxChange)
  const onSelectRiskEvidenceRef = useRef(onSelectRiskEvidence)

  const [coordinate, setCoordinate] = useState<LngLat | null>(null)
  const [hovered, setHovered] = useState<HoveredInfo | null>(null)
  const [mapError, setMapError] = useState(false)

  useEffect(() => {
    onMapClickPointRef.current = onMapClickPoint
    onSelectAreaRef.current = onSelectArea
    onAddDrawVertexRef.current = onAddDrawVertex
    onSelectLayerFeatureRef.current = onSelectLayerFeature
    onViewportBboxChangeRef.current = onViewportBboxChange
    onSelectRiskEvidenceRef.current = onSelectRiskEvidence
    isDrawingRef.current = isDrawing
    areasInteractiveRef.current = areasInteractive
    layersInteractiveRef.current = layersInteractive
    riskInteractiveRef.current = riskInteractive
  }, [
    onMapClickPoint,
    onSelectArea,
    onAddDrawVertex,
    onSelectLayerFeature,
    onViewportBboxChange,
    onSelectRiskEvidence,
    isDrawing,
    areasInteractive,
    layersInteractive,
    riskInteractive,
  ])

  useEffect(() => {
    latestDataRef.current = featureCollection ?? EMPTY_FEATURE_COLLECTION
    latestAreasRef.current = areasCollection ?? EMPTY_AREAS_COLLECTION
    latestVisibleRef.current = layerVisible
    latestSelectedIdRef.current = selectedMunicipality?.properties.ibgeCode ?? null
    latestSelectedAreaIdRef.current = selectedArea?.properties.id ?? null
    latestDrawRef.current = buildDrawGeoJson(drawVertices, draftGeometry)
    socioCatalogRef.current = socioLayersCatalog
    socioStatesRef.current = socioLayerStates
    selectedLayerFeatureRef.current = selectedLayerFeature
    riskEvidencesRef.current = riskEvidences ?? EMPTY_RISK_COLLECTION
    selectedRiskEvidenceIdRef.current = selectedRiskEvidenceId ?? ''
  }, [
    featureCollection,
    areasCollection,
    layerVisible,
    selectedMunicipality,
    selectedArea,
    drawVertices,
    draftGeometry,
    socioLayersCatalog,
    socioLayerStates,
    selectedLayerFeature,
    riskEvidences,
    selectedRiskEvidenceId,
  ])

  const clearHoverState = (instance: LibreMap) => {
    instance.getCanvas().style.cursor = ''
    if (hoveredIdRef.current && instance.getSource(SOURCE_ID)) {
      instance.setFeatureState({ source: SOURCE_ID, id: hoveredIdRef.current }, { hover: false })
    }
    hoveredIdRef.current = null
    setHovered(null)
  }

  useEffect(() => {
    if (!container.current) return

    let instance: LibreMap
    try {
      instance = new maplibre.Map({
        container: container.current,
        style: styleUrl,
        center: [longitude, latitude],
        zoom: initialZoom,
        renderWorldCopies: false,
        attributionControl: {
          compact: true,
          customAttribution:
            '<a href="https://maplibre.org/">MapLibre</a> | IBGE | ICMBio/INDE | INPE/TerraBrasilis',
        },
        locale: {
          'Map.Title': 'Mapa interativo',
          'NavigationControl.ZoomIn': 'Ampliar mapa',
          'NavigationControl.ZoomOut': 'Reduzir mapa',
          'NavigationControl.ResetBearing': 'Orientar para o norte',
          'AttributionControl.ToggleAttribution': 'Alternar atribuição do mapa',
        },
      })
    } catch {
      const frame = requestAnimationFrame(() => setMapError(true))
      return () => cancelAnimationFrame(frame)
    }

    map.current = instance
    styleReady.current = false
    instance.addControl(new maplibre.NavigationControl(), 'top-right')
    instance.addControl(new maplibre.ScaleControl({ unit: 'metric' }), 'bottom-left')

    const applySelectedState = (nextSelectedId: string | null) => {
      if (!instance.getSource(SOURCE_ID)) return
      if (selectedIdRef.current && selectedIdRef.current !== nextSelectedId) {
        instance.setFeatureState({ source: SOURCE_ID, id: selectedIdRef.current }, { selected: false })
      }
      if (nextSelectedId) {
        instance.setFeatureState({ source: SOURCE_ID, id: nextSelectedId }, { selected: true })
      }
      selectedIdRef.current = nextSelectedId
    }

    const ensureMunicipalitiesLayers = () => {
      if (!instance.getSource(SOURCE_ID)) {
        instance.addSource(SOURCE_ID, {
          type: 'geojson',
          data: latestDataRef.current as unknown as GeoJsonInput,
          promoteId: 'ibgeCode',
        })
      }

      if (!instance.getLayer(FILL_LAYER_ID)) {
        instance.addLayer({
          id: FILL_LAYER_ID,
          type: 'fill',
          source: SOURCE_ID,
          paint: {
            'fill-color': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              '#0b4c32',
              ['boolean', ['feature-state', 'hover'], false],
              '#15803d',
              '#107343',
            ],
            'fill-opacity': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              0.42,
              ['boolean', ['feature-state', 'hover'], false],
              0.28,
              0.14,
            ],
          },
        })
      }

      if (!instance.getLayer(OUTLINE_LAYER_ID)) {
        instance.addLayer({
          id: OUTLINE_LAYER_ID,
          type: 'line',
          source: SOURCE_ID,
          paint: {
            'line-color': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              '#062e1e',
              ['boolean', ['feature-state', 'hover'], false],
              '#0b4c32',
              '#14532d',
            ],
            'line-width': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              3,
              ['boolean', ['feature-state', 'hover'], false],
              2,
              1.15,
            ],
            'line-opacity': 0.9,
          },
        })
      }

      setLayerVisibility(instance, latestVisibleRef.current)
      applySelectedState(latestSelectedIdRef.current)

      if (!instance.getSource(AREAS_SOURCE_ID)) {
        instance.addSource(AREAS_SOURCE_ID, {
          type: 'geojson',
          data: latestAreasRef.current as unknown as GeoJsonInput,
          promoteId: 'id',
        })
      }

      if (!instance.getLayer(AREAS_FILL_LAYER_ID)) {
        instance.addLayer({
          id: AREAS_FILL_LAYER_ID,
          type: 'fill',
          source: AREAS_SOURCE_ID,
          paint: {
            'fill-color': [
              'match',
              ['get', 'origin'],
              'car_official',
              '#1d4ed8',
              '#d97706',
            ],
            'fill-opacity': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              0.42,
              0.24,
            ],
          },
        })
      }

      if (!instance.getLayer(AREAS_OUTLINE_LAYER_ID)) {
        instance.addLayer({
          id: AREAS_OUTLINE_LAYER_ID,
          type: 'line',
          source: AREAS_SOURCE_ID,
          paint: {
            'line-color': [
              'match',
              ['get', 'origin'],
              'car_official',
              '#1e3a8a',
              '#92400e',
            ],
            'line-width': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              3.2,
              2,
            ],
          },
        })
      }

      if (latestSelectedAreaIdRef.current) {
        instance.setFeatureState(
          { source: AREAS_SOURCE_ID, id: latestSelectedAreaIdRef.current },
          { selected: true },
        )
        selectedAreaIdRef.current = latestSelectedAreaIdRef.current
      }

      if (!instance.getSource(DRAW_SOURCE_ID)) {
        instance.addSource(DRAW_SOURCE_ID, {
          type: 'geojson',
          data: latestDrawRef.current as unknown as GeoJsonInput,
        })
      }

      if (!instance.getLayer(DRAW_FILL_LAYER_ID)) {
        instance.addLayer({
          id: DRAW_FILL_LAYER_ID,
          type: 'fill',
          source: DRAW_SOURCE_ID,
          filter: ['==', ['geometry-type'], 'Polygon'],
          paint: {
            'fill-color': '#f59e0b',
            'fill-opacity': 0.25,
          },
        })
      }

      if (!instance.getLayer(DRAW_LINE_LAYER_ID)) {
        instance.addLayer({
          id: DRAW_LINE_LAYER_ID,
          type: 'line',
          source: DRAW_SOURCE_ID,
          filter: ['in', ['geometry-type'], ['literal', ['LineString', 'Polygon']]],
          paint: {
            'line-color': '#b45309',
            'line-width': 2.5,
            'line-dasharray': [2, 1.5],
          },
        })
      }

      if (!instance.getLayer(DRAW_POINTS_LAYER_ID)) {
        instance.addLayer({
          id: DRAW_POINTS_LAYER_ID,
          type: 'circle',
          source: DRAW_SOURCE_ID,
          filter: ['==', ['geometry-type'], 'Point'],
          paint: {
            'circle-radius': 5,
            'circle-color': '#ffffff',
            'circle-stroke-color': '#b45309',
            'circle-stroke-width': 2.5,
          },
        })
      }
    }

    const handleMouseMove = (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0]
      if (!feature) return
      const ibgeCode =
        typeof feature.properties?.ibgeCode === 'string' ? feature.properties.ibgeCode : null

      if (!ibgeCode) return

      instance.getCanvas().style.cursor = 'pointer'
      if (hoveredIdRef.current === ibgeCode) return

      if (hoveredIdRef.current) {
        instance.setFeatureState({ source: SOURCE_ID, id: hoveredIdRef.current }, { hover: false })
      }
      hoveredIdRef.current = ibgeCode
      instance.setFeatureState({ source: SOURCE_ID, id: ibgeCode }, { hover: true })

      const name = typeof feature.properties?.name === 'string' ? feature.properties.name : ibgeCode
      const stateAbbr =
        typeof feature.properties?.stateAbbr === 'string' ? feature.properties.stateAbbr : ''
      const rawArea = feature.properties?.areaKm2
      const areaKm2 = typeof rawArea === 'number' ? rawArea : Number.isFinite(Number(rawArea)) ? Number(rawArea) : null

      setHovered((previous) =>
        previous?.ibgeCode === ibgeCode ? previous : { ibgeCode, name, stateAbbr, areaKm2 },
      )
    }

    const handleMouseLeave = () => {
      instance.getCanvas().style.cursor = ''
      if (hoveredIdRef.current && instance.getSource(SOURCE_ID)) {
        instance.setFeatureState({ source: SOURCE_ID, id: hoveredIdRef.current }, { hover: false })
      }
      hoveredIdRef.current = null
      setHovered(null)
    }

    const handleMapClick = (event: MapMouseEvent) => {
      const wrapped = event.lngLat.wrap()
      setCoordinate(wrapped)

      if (isDrawingRef.current) {
        onAddDrawVertexRef.current([wrapped.lng, wrapped.lat])
        return
      }

      if (riskInteractiveRef.current && styleReady.current && instance.getLayer(RISK_FILL_LAYER_ID)) {
        const riskHits = instance.queryRenderedFeatures(event.point, {
          layers: [RISK_FILL_LAYER_ID],
        })
        const evidenceId = riskHits[0]?.properties?.evidenceId
        if (typeof evidenceId === 'string') {
          onSelectRiskEvidenceRef.current(evidenceId)
          return
        }
      }

      if (layersInteractiveRef.current && styleReady.current) {
        const visibleSocioFillLayers = socioCatalogRef.current
          .filter((item) => socioStatesRef.current[item.id]?.visible)
          .map((item) => socioFillLayerId(item.id))
          .filter((id) => Boolean(instance.getLayer(id)))
          .reverse()
        if (visibleSocioFillLayers.length > 0) {
          const socioHits = instance.queryRenderedFeatures(event.point, {
            layers: visibleSocioFillLayers,
          })
          const hit = socioHits[0]
          const hitLayerId = hit?.properties?.layerId
          const hitFeatureKey = hit?.properties?.featureKey
          if (typeof hitLayerId === 'string' && typeof hitFeatureKey === 'string') {
            const matchedCollection = socioStatesRef.current[hitLayerId]?.collection
            const matchedFeature = matchedCollection?.features.find(
              (feature) => feature.properties.featureKey === hitFeatureKey,
            )
            if (matchedFeature) {
              onSelectLayerFeatureRef.current(hitLayerId as LayerId, matchedFeature.id)
              return
            }
          }
        }
      }

      if (areasInteractiveRef.current && styleReady.current && instance.getLayer(AREAS_FILL_LAYER_ID)) {
        const areaHits = instance.queryRenderedFeatures(event.point, {
          layers: [AREAS_FILL_LAYER_ID],
        })
        const areaId = areaHits[0]?.properties?.id
        if (typeof areaId === 'string') {
          onSelectAreaRef.current(areaId)
          return
        }
      }

      let renderedIbgeCode: string | null = null
      if (styleReady.current && instance.getLayer(FILL_LAYER_ID)) {
        const hits = instance.queryRenderedFeatures(event.point, { layers: [FILL_LAYER_ID] })
        const code = hits[0]?.properties?.ibgeCode
        if (typeof code === 'string') {
          renderedIbgeCode = code
        }
      }

      onMapClickPointRef.current(wrapped.lng, wrapped.lat, renderedIbgeCode)
    }

    const emitViewportBbox = () => {
      const bounds = instance.getBounds()
      const bbox: BBox = [
        clamp(bounds.getWest(), -180, 180),
        clamp(bounds.getSouth(), -90, 90),
        clamp(bounds.getEast(), -180, 180),
        clamp(bounds.getNorth(), -90, 90),
      ]
      if (bbox[0] < bbox[2] && bbox[1] < bbox[3]) {
        onViewportBboxChangeRef.current(bbox)
      }
    }

    const syncSocioLayers = () => {
      const beforeLayerId = instance.getLayer(AREAS_FILL_LAYER_ID) ? AREAS_FILL_LAYER_ID : undefined
      for (const layer of socioCatalogRef.current) {
        const srcId = socioSourceId(layer.id)
        const fillId = socioFillLayerId(layer.id)
        const outlineId = socioOutlineLayerId(layer.id)
        const state = socioStatesRef.current[layer.id]
        const data: LayerFeaturesCollection | typeof EMPTY_SOCIO_COLLECTION =
          state?.collection ?? EMPTY_SOCIO_COLLECTION
        const visibility = state?.visible ? 'visible' : 'none'
        const selectedKey =
          selectedLayerFeatureRef.current?.properties.layerId === layer.id
            ? selectedLayerFeatureRef.current.properties.featureKey
            : ''

        if (!instance.getSource(srcId)) {
          instance.addSource(srcId, {
            type: 'geojson',
            data: data as unknown as GeoJsonInput,
          })
        } else {
          const source = instance.getSource(srcId) as GeoJSONSource
          source.setData(data as unknown as GeoJsonInput)
        }

        if (!instance.getLayer(fillId)) {
          instance.addLayer(
            {
              id: fillId,
              type: 'fill',
              source: srcId,
              layout: { visibility },
              paint: {
                'fill-color': layer.style.fillColor,
                'fill-opacity': [
                  'case',
                  ['==', ['get', 'featureKey'], selectedKey],
                  Math.min(0.62, layer.style.fillOpacity + 0.25),
                  layer.style.fillOpacity,
                ],
              },
            },
            beforeLayerId,
          )
        } else {
          instance.setLayoutProperty(fillId, 'visibility', visibility)
          instance.setPaintProperty(fillId, 'fill-opacity', [
            'case',
            ['==', ['get', 'featureKey'], selectedKey],
            Math.min(0.62, layer.style.fillOpacity + 0.25),
            layer.style.fillOpacity,
          ])
        }

        if (!instance.getLayer(outlineId)) {
          instance.addLayer(
            {
              id: outlineId,
              type: 'line',
              source: srcId,
              layout: { visibility },
              paint: {
                'line-color': layer.style.lineColor,
                'line-width': [
                  'case',
                  ['==', ['get', 'featureKey'], selectedKey],
                  layer.style.lineWidth + 1.8,
                  layer.style.lineWidth,
                ],
              },
            },
            beforeLayerId,
          )
        } else {
          instance.setLayoutProperty(outlineId, 'visibility', visibility)
          instance.setPaintProperty(outlineId, 'line-width', [
            'case',
            ['==', ['get', 'featureKey'], selectedKey],
            layer.style.lineWidth + 1.8,
            layer.style.lineWidth,
          ])
        }
      }
    }

    const syncRiskLayer = () => {
      const beforeLayerId = instance.getLayer(DRAW_FILL_LAYER_ID) ? DRAW_FILL_LAYER_ID : undefined
      const selectedKey = selectedRiskEvidenceIdRef.current
      if (!instance.getSource(RISK_SOURCE_ID)) {
        instance.addSource(RISK_SOURCE_ID, {
          type: 'geojson',
          data: riskEvidencesRef.current as unknown as GeoJsonInput,
        })
      } else {
        const source = instance.getSource(RISK_SOURCE_ID) as GeoJSONSource
        source.setData(riskEvidencesRef.current as unknown as GeoJsonInput)
      }

      if (!instance.getLayer(RISK_FILL_LAYER_ID)) {
        instance.addLayer(
          {
            id: RISK_FILL_LAYER_ID,
            type: 'fill',
            source: RISK_SOURCE_ID,
            paint: {
              'fill-color': [
                'case',
                ['==', ['get', 'evidenceId'], selectedKey],
                '#be123c',
                '#e11d48',
              ],
              'fill-opacity': [
                'case',
                ['==', ['get', 'evidenceId'], selectedKey],
                0.7,
                0.46,
              ],
            },
          },
          beforeLayerId,
        )
      } else {
        instance.setPaintProperty(RISK_FILL_LAYER_ID, 'fill-color', [
          'case',
          ['==', ['get', 'evidenceId'], selectedKey],
          '#be123c',
          '#e11d48',
        ])
        instance.setPaintProperty(RISK_FILL_LAYER_ID, 'fill-opacity', [
          'case',
          ['==', ['get', 'evidenceId'], selectedKey],
          0.7,
          0.46,
        ])
      }

      if (!instance.getLayer(RISK_OUTLINE_LAYER_ID)) {
        instance.addLayer(
          {
            id: RISK_OUTLINE_LAYER_ID,
            type: 'line',
            source: RISK_SOURCE_ID,
            paint: {
              'line-color': '#881337',
              'line-width': [
                'case',
                ['==', ['get', 'evidenceId'], selectedKey],
                3.6,
                2.2,
              ],
            },
          },
          beforeLayerId,
        )
      } else {
        instance.setPaintProperty(RISK_OUTLINE_LAYER_ID, 'line-width', [
          'case',
          ['==', ['get', 'evidenceId'], selectedKey],
          3.6,
          2.2,
        ])
      }
    }

    const handleLoad = () => {
      setMapError(false)
      styleReady.current = true
      ensureMunicipalitiesLayers()
      syncSocioLayers()
      syncRiskLayer()
      emitViewportBbox()
      instance.on('mousemove', FILL_LAYER_ID, handleMouseMove)
      instance.on('mouseleave', FILL_LAYER_ID, handleMouseLeave)
    }

    const handleError = () => {
      if (!instance.isStyleLoaded()) setMapError(true)
    }

    const handleIdle = () => {
      if (instance.isStyleLoaded()) setMapError(false)
    }

    instance.on('click', handleMapClick)
    instance.on('moveend', emitViewportBbox)
    instance.on('load', handleLoad)
    instance.on('error', handleError)
    instance.on('idle', handleIdle)

    return () => {
      styleReady.current = false
      hoveredIdRef.current = null
      selectedIdRef.current = null
      selectedAreaIdRef.current = null
      instance.off('click', handleMapClick)
      instance.off('moveend', emitViewportBbox)
      instance.off('mousemove', FILL_LAYER_ID, handleMouseMove)
      instance.off('mouseleave', FILL_LAYER_ID, handleMouseLeave)
      instance.off('load', handleLoad)
      instance.off('error', handleError)
      instance.off('idle', handleIdle)
      instance.remove()
      map.current = null
    }
  }, [initialZoom, latitude, longitude, styleUrl])

  useEffect(() => {
    const instance = map.current
    if (!instance || !styleReady.current) return

    clearHoverState(instance)
    const source = instance.getSource(SOURCE_ID) as GeoJSONSource | undefined
    if (source) {
      source.setData((featureCollection ?? EMPTY_FEATURE_COLLECTION) as unknown as GeoJsonInput)
    }
  }, [featureCollection])

  useEffect(() => {
    const instance = map.current
    if (!instance || !styleReady.current) return
    if (!layerVisible) {
      clearHoverState(instance)
    }
    setLayerVisibility(instance, layerVisible)
  }, [layerVisible])

  useEffect(() => {
    const instance = map.current
    if (!instance || !styleReady.current || !instance.getSource(SOURCE_ID)) return

    const nextId = selectedMunicipality?.properties.ibgeCode ?? null
    if (selectedIdRef.current && selectedIdRef.current !== nextId) {
      instance.setFeatureState({ source: SOURCE_ID, id: selectedIdRef.current }, { selected: false })
    }
    if (nextId) {
      instance.setFeatureState({ source: SOURCE_ID, id: nextId }, { selected: true })
    }
    selectedIdRef.current = nextId
  }, [selectedMunicipality, featureCollection])

  useEffect(() => {
    const instance = map.current
    if (!instance || !styleReady.current) return
    const source = instance.getSource(AREAS_SOURCE_ID) as GeoJSONSource | undefined
    if (source) {
      source.setData((areasCollection ?? EMPTY_AREAS_COLLECTION) as unknown as GeoJsonInput)
    }
  }, [areasCollection])

  useEffect(() => {
    const instance = map.current
    if (!instance || !styleReady.current || !instance.getSource(AREAS_SOURCE_ID)) return
    const nextId = selectedArea?.properties.id ?? null
    if (selectedAreaIdRef.current && selectedAreaIdRef.current !== nextId) {
      instance.setFeatureState(
        { source: AREAS_SOURCE_ID, id: selectedAreaIdRef.current },
        { selected: false },
      )
    }
    if (nextId) {
      instance.setFeatureState({ source: AREAS_SOURCE_ID, id: nextId }, { selected: true })
    }
    selectedAreaIdRef.current = nextId
  }, [selectedArea, areasCollection])

  useEffect(() => {
    const instance = map.current
    if (!instance || !styleReady.current) return
    const source = instance.getSource(DRAW_SOURCE_ID) as GeoJSONSource | undefined
    if (source) {
      source.setData(buildDrawGeoJson(drawVertices, draftGeometry) as unknown as GeoJsonInput)
    }
  }, [drawVertices, draftGeometry])

  useEffect(() => {
    const instance = map.current
    if (!instance || !styleReady.current) return
    const beforeLayerId = instance.getLayer(AREAS_FILL_LAYER_ID) ? AREAS_FILL_LAYER_ID : undefined

    for (const layer of socioLayersCatalog) {
      const srcId = socioSourceId(layer.id)
      const fillId = socioFillLayerId(layer.id)
      const outlineId = socioOutlineLayerId(layer.id)
      const state = socioLayerStates[layer.id]
      const data = state?.collection ?? EMPTY_SOCIO_COLLECTION
      const visibility = state?.visible ? 'visible' : 'none'
      const selectedKey =
        selectedLayerFeature?.properties.layerId === layer.id
          ? selectedLayerFeature.properties.featureKey
          : ''

      if (!instance.getSource(srcId)) {
        instance.addSource(srcId, {
          type: 'geojson',
          data: data as unknown as GeoJsonInput,
        })
      } else {
        const source = instance.getSource(srcId) as GeoJSONSource
        source.setData(data as unknown as GeoJsonInput)
      }

      if (!instance.getLayer(fillId)) {
        instance.addLayer(
          {
            id: fillId,
            type: 'fill',
            source: srcId,
            layout: { visibility },
            paint: {
              'fill-color': layer.style.fillColor,
              'fill-opacity': [
                'case',
                ['==', ['get', 'featureKey'], selectedKey],
                Math.min(0.62, layer.style.fillOpacity + 0.25),
                layer.style.fillOpacity,
              ],
            },
          },
          beforeLayerId,
        )
      } else {
        instance.setLayoutProperty(fillId, 'visibility', visibility)
        instance.setPaintProperty(fillId, 'fill-opacity', [
          'case',
          ['==', ['get', 'featureKey'], selectedKey],
          Math.min(0.62, layer.style.fillOpacity + 0.25),
          layer.style.fillOpacity,
        ])
      }

      if (!instance.getLayer(outlineId)) {
        instance.addLayer(
          {
            id: outlineId,
            type: 'line',
            source: srcId,
            layout: { visibility },
            paint: {
              'line-color': layer.style.lineColor,
              'line-width': [
                'case',
                ['==', ['get', 'featureKey'], selectedKey],
                layer.style.lineWidth + 1.8,
                layer.style.lineWidth,
              ],
            },
          },
          beforeLayerId,
        )
      } else {
        instance.setLayoutProperty(outlineId, 'visibility', visibility)
        instance.setPaintProperty(outlineId, 'line-width', [
          'case',
          ['==', ['get', 'featureKey'], selectedKey],
          layer.style.lineWidth + 1.8,
          layer.style.lineWidth,
        ])
      }
    }
  }, [socioLayersCatalog, socioLayerStates, selectedLayerFeature])

  useEffect(() => {
    const instance = map.current
    if (!instance) return
    if (isDrawing) {
      clearHoverState(instance)
      instance.getCanvas().style.cursor = 'crosshair'
    } else {
      instance.getCanvas().style.cursor = ''
    }
  }, [isDrawing])

  useEffect(() => {
    const instance = map.current
    if (!instance || addCenterVertexNonce === 0 || !isDrawingRef.current) return
    const center = instance.getCenter().wrap()
    onAddDrawVertexRef.current([center.lng, center.lat])
  }, [addCenterVertexNonce])

  useEffect(() => {
    const instance = map.current
    if (!instance || !focusRequest) return

    const [minLng, minLat, maxLng, maxLat] = focusRequest.bbox
    instance.fitBounds(
      [
        [minLng, minLat],
        [maxLng, maxLat],
      ],
      { padding: 48, duration: 700, maxZoom: 11 },
    )
  }, [focusRequest])

  useEffect(() => {
    const instance = map.current
    if (!instance || !styleReady.current) return
    const selectedKey = selectedRiskEvidenceId ?? ''
    const source = instance.getSource(RISK_SOURCE_ID) as GeoJSONSource | undefined
    if (source) {
      source.setData((riskEvidences ?? EMPTY_RISK_COLLECTION) as unknown as GeoJsonInput)
    }
    if (instance.getLayer(RISK_FILL_LAYER_ID)) {
      instance.setPaintProperty(RISK_FILL_LAYER_ID, 'fill-color', [
        'case',
        ['==', ['get', 'evidenceId'], selectedKey],
        '#be123c',
        '#e11d48',
      ])
      instance.setPaintProperty(RISK_FILL_LAYER_ID, 'fill-opacity', [
        'case',
        ['==', ['get', 'evidenceId'], selectedKey],
        0.7,
        0.46,
      ])
    }
    if (instance.getLayer(RISK_OUTLINE_LAYER_ID)) {
      instance.setPaintProperty(RISK_OUTLINE_LAYER_ID, 'line-width', [
        'case',
        ['==', ['get', 'evidenceId'], selectedKey],
        3.6,
        2.2,
      ])
    }
  }, [riskEvidences, selectedRiskEvidenceId])

  function handleResetCamera() {
    onResetView()
    if (!map.current) return
    if (coverageBbox) {
      const [minLng, minLat, maxLng, maxLat] = coverageBbox
      map.current.fitBounds(
        [
          [minLng, minLat],
          [maxLng, maxLat],
        ],
        { padding: 36, duration: 700, maxZoom: 10, bearing: 0, pitch: 0 },
      )
      return
    }
    map.current.easeTo({ center: [longitude, latitude], zoom: initialZoom, bearing: 0, pitch: 0 })
  }

  function handleFilterCurrentViewport() {
    const instance = map.current
    if (!instance) return
    const bounds = instance.getBounds()
    const bbox: BBox = [
      clamp(bounds.getWest(), -180, 180),
      clamp(bounds.getSouth(), -90, 90),
      clamp(bounds.getEast(), -180, 180),
      clamp(bounds.getNorth(), -90, 90),
    ]
    if (bbox[0] < bbox[2] && bbox[1] < bbox[3]) {
      onFilterByViewport(bbox)
    }
  }

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Visualização cartográfica">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-background px-4 py-2 sm:px-6">
        <div className="flex items-center gap-2 text-sm font-semibold text-primary sm:text-base">
          <MapPin className="size-4 shrink-0" aria-hidden="true" />
          <span>{selectedMunicipality ? `${selectedMunicipality.properties.name}, ${selectedMunicipality.properties.stateAbbr}` : locationLabel}</span>
          {isLoadingData && (
            <Loader2 className="size-4 animate-spin text-primary/70" aria-label="Carregando dados" />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-primary/40 text-primary"
            onClick={handleFilterCurrentViewport}
          >
            <Filter className="size-3.5" aria-hidden="true" />
            Filtrar área visível
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-primary/40 text-primary"
            onClick={handleResetCamera}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            Enquadrar cobertura
          </Button>
        </div>
      </div>

      <div className="relative min-h-56 flex-1 bg-[#e7eee4]">
        <div className="absolute inset-0">
          <div ref={container} className="map-view h-full w-full" />
        </div>

        {hovered && !layersInteractive && !riskInteractive && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute top-3 left-3 z-10 rounded-lg border border-primary/25 bg-background/95 px-3 py-2 text-xs shadow-md backdrop-blur-xs"
          >
            <p className="font-semibold text-primary">
              {hovered.name}
              {hovered.stateAbbr ? (
                <>
                  {' '}
                  <span className="font-normal text-muted-foreground">({hovered.stateAbbr})</span>
                </>
              ) : null}
            </p>
            <p className="mt-0.5 text-muted-foreground tabular-nums">
              IBGE {hovered.ibgeCode}
              {hovered.areaKm2 !== null ? ` • ${areaFormat.format(hovered.areaKm2)} km²` : ''}
            </p>
          </div>
        )}

        {(socioLayersCatalog.some((layer) => socioLayerStates[layer.id]?.visible) ||
          (riskEvidences && riskEvidences.features.length > 0)) && (
          <div
            aria-label="Legenda de camadas ativas"
            className="pointer-events-none absolute bottom-12 left-3 z-10 hidden max-w-60 rounded-lg border border-border bg-background/95 px-2.5 py-2 text-xs shadow-md backdrop-blur-xs sm:block"
          >
            <p className="mb-1 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
              Camadas ativas
            </p>
            <ul className="space-y-1">
              {riskEvidences && riskEvidences.features.length > 0 && (
                <li className="flex items-center justify-between gap-3 text-[11px]">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="inline-block size-2.5 shrink-0 rounded-xs border border-[#881337] bg-[#e11d48]/70"
                    />
                    <span className="truncate font-medium text-foreground">Interseções de risco</span>
                  </span>
                  <span className="shrink-0 font-semibold text-rose-800 tabular-nums">
                    {riskEvidences.features.length}
                  </span>
                </li>
              )}
              {socioLayersCatalog
                .filter((layer) => socioLayerStates[layer.id]?.visible)
                .map((layer) => {
                  const state = socioLayerStates[layer.id]
                  const statusLabel = state?.loading
                    ? 'carregando...'
                    : state?.unavailable
                      ? 'indisponível'
                      : state?.collection?.metadata.sourceStatus === 'outside_coverage'
                        ? 'fora da cobertura'
                        : state?.collection?.metadata.sourceStatus === 'bbox_too_large'
                          ? 'aproxime o mapa'
                          : state?.collection
                            ? String(state.collection.metadata.count)
                            : '—'
                  return (
                    <li key={layer.id} className="flex items-center justify-between gap-3 text-[11px]">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="inline-block size-2.5 shrink-0 rounded-xs border"
                          style={{
                            backgroundColor: layer.style.fillColor,
                            borderColor: layer.style.lineColor,
                            opacity: Math.min(1, layer.style.fillOpacity + 0.5),
                          }}
                        />
                        <span className="truncate text-foreground">{layer.shortName}</span>
                      </span>
                      <span
                        className={`shrink-0 tabular-nums ${
                          state?.unavailable ? 'font-medium text-red-700' : 'text-muted-foreground'
                        }`}
                      >
                        {statusLabel}
                      </span>
                    </li>
                  )
                })}
            </ul>
          </div>
        )}

        {mapError && (
          <p
            role="alert"
            className="pointer-events-none absolute inset-x-12 top-4 z-10 mx-auto w-fit rounded-md bg-background px-3 py-2 text-center text-sm shadow"
          >
            Não foi possível carregar o mapa-base.
          </p>
        )}
      </div>

      <footer className="flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-border bg-background px-4 py-2 text-sm sm:px-6">
        <div className="flex items-center gap-2">
          <Crosshair className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <output aria-live="polite" className="flex flex-wrap gap-x-5 tabular-nums">
            {coordinate ? (
              <>
                <span>
                  Latitude <strong>{coordinateFormat.format(coordinate.lat)}°</strong>
                </span>
                <span>
                  Longitude <strong>{coordinateFormat.format(coordinate.lng)}°</strong>
                </span>
              </>
            ) : isDrawing ? (
              'Clique no mapa ou use "Marcar centro" para adicionar vértices.'
            ) : riskInteractive ? (
              'Clique em uma interseção destacada para inspecionar a evidência.'
            ) : layersInteractive ? (
              'Clique em uma feição socioambiental ou ative camadas no painel.'
            ) : areasInteractive ? (
              'Clique em uma área salva no mapa ou gerencie no painel.'
            ) : (
              'Clique em um município no mapa para inspecionar.'
            )}
          </output>
        </div>
        {(isPointLookupPending || pointLookupNote) && (
          <span className="text-xs text-muted-foreground">
            {isPointLookupPending ? 'Consultando ponto no PostGIS...' : pointLookupNote}
          </span>
        )}
      </footer>
    </section>
  )
}
