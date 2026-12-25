import type { BBox, LngLatTuple } from '@/types/municipality'

export type AreaOrigin = 'drawn' | 'imported' | 'car_official'

export type CoverageStatus = 'full' | 'partial' | 'outside_coverage'

export type AreaGeometryInput =
  | { type: 'Polygon'; coordinates: number[][][] }
  | { type: 'MultiPolygon'; coordinates: number[][][][] }

export interface IntersectedMunicipality {
  ibgeCode: string
  name: string
  stateAbbr: string
  sourceYear: number
  intersectionAreaHa: number
  percentageOfArea: number
}

export interface CoverageInfo {
  status: CoverageStatus
  coveredAreaHa: number
  coveragePercentage: number
  importedStates: string[]
  message: string
}

export interface AreaProperties {
  id: string
  name: string
  origin: AreaOrigin
  carCode: string | null
  sourceName: string | null
  notes: string | null
  areaHa: number
  areaKm2: number
  centroid: LngLatTuple
  municipalities: IntersectedMunicipality[]
  coverage: CoverageInfo
  createdAt: string
  updatedAt: string
}

export interface AreaFeature {
  type: 'Feature'
  id: string
  bbox: BBox
  geometry: {
    type: 'MultiPolygon'
    coordinates: number[][][][]
  }
  properties: AreaProperties
}

export interface AreaPreviewFeature {
  type: 'Feature'
  bbox: BBox
  geometry: {
    type: 'MultiPolygon'
    coordinates: number[][][][]
  }
  properties: {
    areaHa: number
    areaKm2: number
    centroid: LngLatTuple
    municipalities: IntersectedMunicipality[]
    coverage: CoverageInfo
  }
}

export interface AreasFiltersMetadata {
  origin: AreaOrigin | null
  q: string | null
  bbox: BBox | null
}

export interface AreasFeatureCollection {
  type: 'FeatureCollection'
  bbox?: BBox
  metadata: {
    crs: 'EPSG:4326'
    count: number
    filters: AreasFiltersMetadata
  }
  features: AreaFeature[]
}

export interface AreasQueryParams {
  origin?: AreaOrigin
  q?: string
  bbox?: BBox
}

export interface CreateAreaPayload {
  name: string
  origin: AreaOrigin
  carCode?: string | null
  sourceName?: string | null
  notes?: string | null
  geometry: AreaGeometryInput
}

export interface UpdateAreaPayload {
  name?: string
  origin?: AreaOrigin
  carCode?: string | null
  sourceName?: string | null
  notes?: string | null
  geometry?: AreaGeometryInput
}
