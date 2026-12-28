import type { AreaGeometryInput, AreaOrigin } from '@/types/area'
import type { LayerCoverageStatus, LayerId } from '@/types/layer'
import type { BBox } from '@/types/municipality'

export type RiskSeverity =
  | 'none'
  | 'low'
  | 'medium'
  | 'high'
  | 'critical'
  | 'inconclusive'

export type RiskCompleteness = 'complete' | 'partial' | 'insufficient'

export type RiskLayerStatus =
  | 'evaluated'
  | 'unavailable'
  | 'outside_coverage'
  | 'bbox_too_large'

export interface RiskMethodologyResponse {
  version: '1.0.0'
  maxScore: 100
  multiLayerBonus: 10
  severityBands: Array<{
    severity: RiskSeverity
    label: string
    minScore: number | null
    maxScore: number | null
    description: string
  }>
  layers: Array<{
    layerId: LayerId
    maxPoints: number
    summary: string
  }>
}

export type RiskAnalyzeRequest = (
  | { areaId: string; geometry?: never }
  | { geometry: AreaGeometryInput; areaId?: never }
) & {
  layerIds?: LayerId[]
  limitPerLayer?: number
}

export interface RiskScoreFactor {
  code: string
  layerId: LayerId | null
  label: string
  points: number
  rationale: string
}

export interface RiskLayerResult {
  layerId: LayerId
  layerName: string
  shortName: string
  agency: string
  attribution: string
  status: RiskLayerStatus
  coverageStatus: LayerCoverageStatus
  truncated: boolean
  matchedCount: number | null
  fetchedFeatureCount: number
  intersectedFeatureCount: number
  invalidGeometriesSkipped: number
  overlapAreaHa: number
  overlapPct: number
  layerSeverity: Exclude<RiskSeverity, 'inconclusive'> | null
  points: number
  cached: boolean
  fetchedAt: string
  message: string | null
}

export interface RiskEvidenceProperties {
  evidenceId: string
  layerId: LayerId
  layerShortName: string
  featureKey: string
  title: string
  subtitle: string | null
  category: string | null
  status: string | null
  referenceDate: string | null
  overlapAreaHa: number
  overlapPct: number
  featureAreaHa: number
  attributes: Record<string, string | number | null>
}

export interface RiskEvidenceFeature {
  type: 'Feature'
  id: string
  bbox: BBox
  geometry: {
    type: 'MultiPolygon'
    coordinates: [number, number][][][]
  }
  properties: RiskEvidenceProperties
}

export interface RiskEvidenceCollection {
  type: 'FeatureCollection'
  bbox?: BBox
  features: RiskEvidenceFeature[]
}

export interface RiskAnalysisResponse {
  methodologyVersion: '1.0.0'
  analyzedAt: string
  target: {
    mode: 'area' | 'geometry'
    areaId: string | null
    areaName: string | null
    origin: AreaOrigin | null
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
  scoreBreakdown: RiskScoreFactor[]
  layers: RiskLayerResult[]
  evidences: RiskEvidenceCollection
}
