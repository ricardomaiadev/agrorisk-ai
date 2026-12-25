import type { BBox } from '@/types/municipality'

export type LayerId =
  | 'icmbio_ucs_federais'
  | 'icmbio_embargos'
  | 'inpe_deter_amz'

export type LayerCategory =
  | 'conservation_unit'
  | 'embargo'
  | 'deforestation_alert'

export type LayerCoverageScope = 'national' | 'biome_legal_amazon'

export interface LayerStyle {
  fillColor: string
  fillOpacity: number
  lineColor: string
  lineWidth: number
}

export interface LayerCatalogItem {
  id: LayerId
  name: string
  shortName: string
  category: LayerCategory
  agency: string
  description: string
  protocol: 'OGC WFS 2.0.0'
  serviceUrl: string
  typeName: string
  nativeCrs: 'EPSG:4674'
  coverageScope: LayerCoverageScope
  coverageLabel: string
  coverageBbox: BBox
  license: string
  attribution: string
  maxQuerySpanDeg: number
  defaultLimit: number
  maxLimit: number
  style: LayerStyle
}

export interface LayersCatalogResponse {
  layers: LayerCatalogItem[]
}

export type LayerSourceStatus =
  | 'available'
  | 'outside_coverage'
  | 'bbox_too_large'

export type LayerCoverageStatus =
  | 'full'
  | 'partial'
  | 'outside_coverage'

export interface LayerFeatureProperties {
  layerId: LayerId
  featureKey: string
  title: string
  subtitle: string | null
  category: string | null
  status: string | null
  stateAbbr: string | null
  municipality: string | null
  referenceDate: string | null
  reportedAreaHa: number | null
  featureAreaHa: number | null
  overlapAreaHa: number | null
  overlapPct: number | null
  attributes: Record<string, string | number | null>
}

export interface LayerFeature {
  type: 'Feature'
  id: string
  geometry: {
    type: 'MultiPolygon'
    coordinates: [number, number][][][]
  }
  properties: LayerFeatureProperties
}

export interface LayerFeaturesMetadata {
  crs: 'EPSG:4326'
  layerId: LayerId
  layerName: string
  agency: string
  protocol: 'OGC WFS 2.0.0'
  attribution: string
  count: number
  matchedCount: number | null
  truncated: boolean
  sourceStatus: LayerSourceStatus
  coverageStatus: LayerCoverageStatus
  sourceMessage: string | null
  fetchedAt: string
  cached: boolean
  invalidGeometriesSkipped: number
  filters: {
    bbox: BBox | null
    areaId: string | null
    limit: number
  }
}

export interface LayerFeaturesCollection {
  type: 'FeatureCollection'
  bbox?: BBox
  metadata: LayerFeaturesMetadata
  features: LayerFeature[]
}

export interface LayerFeaturesQueryParams {
  bbox?: BBox
  areaId?: string
  limit?: number
}

export interface LayerRuntimeState {
  visible: boolean
  loading: boolean
  collection: LayerFeaturesCollection | null
  errorMessage: string | null
  unavailable: boolean
}

export type LayerQueryMode = 'viewport' | 'area'
