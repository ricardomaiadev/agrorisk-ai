export type BBox = [minLng: number, minLat: number, maxLng: number, maxLat: number]

export type LngLatTuple = [longitude: number, latitude: number]

export interface MunicipalityProperties {
  ibgeCode: string
  name: string
  stateAbbr: string
  sourceYear: number
  areaKm2: number
  centroid: LngLatTuple
}

export interface MunicipalityGeometry {
  type: 'MultiPolygon'
  coordinates: number[][][][]
}

export interface MunicipalityFeature {
  type: 'Feature'
  id: string
  bbox: BBox
  geometry: MunicipalityGeometry
  properties: MunicipalityProperties
}

export interface MunicipalitiesFiltersMetadata {
  state: string | null
  year: number | null
  q: string | null
  bbox: BBox | null
  point: LngLatTuple | null
  simplify: number
}

export interface MunicipalitiesMetadata {
  crs: 'EPSG:4326'
  count: number
  sourceYear: number | null
  filters: MunicipalitiesFiltersMetadata
}

export interface MunicipalitiesFeatureCollection {
  type: 'FeatureCollection'
  bbox?: BBox
  metadata: MunicipalitiesMetadata
  features: MunicipalityFeature[]
}

export interface MunicipalitiesQueryParams {
  state?: string
  year?: number
  q?: string
  bbox?: BBox
  lng?: number
  lat?: number
  simplify?: number
}
