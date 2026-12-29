import type { AreaOrigin } from '@/types/area'
import type { LayerCoverageStatus, LayerId } from '@/types/layer'
import type { BBox } from '@/types/municipality'
import type {
  RiskAnalysisResponse,
  RiskCompleteness,
  RiskLayerStatus,
  RiskMethodologyResponse,
  RiskSeverity,
} from '@/types/risk'

export interface DatasetEditionSnapshot {
  id: string
  datasetKey: string
  scopeKey: string
  edition: string
  accessMode: 'postgis_reference' | 'wfs_on_demand'
  sourceName: string
  sourceUrl: string
  sourceChecksum: string | null
  status: 'published' | 'verified' | 'failed'
  validatedFeatureCount: number
  collectedAt: string
  publishedAt: string | null
  updatedAt: string
}

export interface RiskAnalysisRecord extends RiskAnalysisResponse {
  id: string
  createdAt: string
  geometryHash: string
  requestedLayerIds: LayerId[]
  target: RiskAnalysisResponse['target'] & {
    carCode: string | null
  }
  datasetEditions: DatasetEditionSnapshot[]
}

export interface RiskAnalysisSummaryItem {
  id: string
  createdAt: string
  analyzedAt: string
  methodologyVersion: string
  geometryHash: string
  requestedLayerIds: LayerId[]
  target: {
    mode: 'area' | 'geometry'
    areaId: string | null
    areaName: string | null
    origin: AreaOrigin | null
    carCode: string | null
    areaHa: number
    bbox: BBox
  }
  summary: {
    score: number | null
    severity: RiskSeverity
    completeness: RiskCompleteness
    evaluatedLayerCount: number
    requestedLayerCount: number
    layersWithOverlaps: number
    totalEvidenceCount: number
    totalAffectedAreaHa: number
    totalAffectedPct: number
    headline: string
    confidenceNote: string | null
  }
  datasetEditionCount: number
}

export interface RiskAnalysisListResponse {
  count: number
  totalCount: number
  limit: number
  offset: number
  items: RiskAnalysisSummaryItem[]
}

export type RiskReportFormat = 'json' | 'csv' | 'md'

export interface RiskReportJsonPayload {
  schemaVersion: '1.0.0'
  generatedAt: string
  methodology: RiskMethodologyResponse
  analysis: RiskAnalysisRecord
}

export interface RiskLayerComparisonDelta {
  layerId: LayerId
  layerName: string
  shortName: string
  inBase: boolean
  inTarget: boolean
  baseStatus: RiskLayerStatus | null
  targetStatus: RiskLayerStatus | null
  baseCoverageStatus: LayerCoverageStatus | null
  targetCoverageStatus: LayerCoverageStatus | null
  basePoints: number | null
  targetPoints: number | null
  pointsDelta: number | null
  baseOverlapAreaHa: number | null
  targetOverlapAreaHa: number | null
  overlapAreaHaDelta: number | null
  baseOverlapPct: number | null
  targetOverlapPct: number | null
  overlapPctDelta: number | null
  baseEvidenceCount: number | null
  targetEvidenceCount: number | null
  evidenceCountDelta: number | null
}

export interface RiskEvidenceDiffItem {
  evidenceId: string
  layerId: LayerId
  layerShortName: string
  featureKey: string
  title: string
  changeType: 'added' | 'removed' | 'changed'
  baseStatus: string | null
  targetStatus: string | null
  baseOverlapAreaHa: number | null
  targetOverlapAreaHa: number | null
  overlapAreaHaDelta: number
  baseOverlapPct: number | null
  targetOverlapPct: number | null
  changedFields: ('title' | 'status' | 'overlapAreaHa')[]
}

export interface DatasetEditionChange {
  datasetKey: string
  scopeKey: string
  changeType: 'added' | 'removed' | 'updated'
  baseEdition: string | null
  targetEdition: string | null
  baseChecksum: string | null
  targetChecksum: string | null
  baseUpdatedAt: string | null
  targetUpdatedAt: string | null
}

export interface RiskComparisonResponse {
  comparedAt: string
  base: RiskAnalysisSummaryItem
  target: RiskAnalysisSummaryItem
  sameArea: boolean
  geometryChanged: boolean
  areaDeltaHa: number
  methodologyChanged: boolean
  layersChanged: boolean
  summaryDelta: {
    scoreDelta: number | null
    severityChanged: boolean
    completenessChanged: boolean
    totalAffectedAreaHaDelta: number
    totalAffectedPctDelta: number
    totalEvidenceCountDelta: number
    layersWithOverlapsDelta: number
  }
  layerDeltas: RiskLayerComparisonDelta[]
  evidenceDiff: {
    added: RiskEvidenceDiffItem[]
    removed: RiskEvidenceDiffItem[]
    changed: RiskEvidenceDiffItem[]
    unchangedCount: number
  }
  datasetEditionChanges: DatasetEditionChange[]
  warnings: string[]
}
