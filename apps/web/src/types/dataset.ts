export type DatasetAccessMode = 'postgis_reference' | 'wfs_on_demand'

export type DatasetEditionStatus = 'published' | 'verified' | 'failed'

export interface DatasetEditionItem {
  id: string
  datasetKey: string
  scopeKey: string
  edition: string
  accessMode: DatasetAccessMode
  sourceName: string
  sourceUrl: string
  sourceChecksum: string | null
  license: string | null
  srid: number
  validatedFeatureCount: number
  status: DatasetEditionStatus
  validationSummary: Record<string, unknown>
  collectedAt: string
  publishedAt: string | null
  updatedAt: string
}

export interface DatasetsListResponse {
  count: number
  editions: DatasetEditionItem[]
}

export interface DatasetRunItem {
  id: string
  editionId: string | null
  datasetKey: string
  scopeKey: string
  edition: string
  pipelineName: string
  dryRun: boolean
  status: 'succeeded' | 'failed'
  rowsChanged: number
  validatedFeatureCount: number
  sourceChecksum: string | null
  validationSummary: Record<string, unknown>
  errorMessage: string | null
  startedAt: string
  finishedAt: string | null
}

export interface DatasetRunsResponse {
  count: number
  runs: DatasetRunItem[]
}

export type DataQualityStatus = 'healthy' | 'degraded'
export type DataQualityCheckStatus = 'pass' | 'fail'

export interface DataQualityCheck {
  code: string
  label: string
  status: DataQualityCheckStatus
  details: Record<string, number | string | boolean | null>
  message: string
}

export interface DataQualityResponse {
  status: DataQualityStatus
  checkedAt: string
  passedChecks: number
  totalChecks: number
  checks: DataQualityCheck[]
}
