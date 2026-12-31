import type { RiskAnalysisRecord } from '../../src/reports/reports.service.js';

export const analysisId = 'abcdef01-1111-4111-8111-111111111111';
export const areaId = 'abcdef02-1111-4111-8111-111111111111';

export const partialAnalysis: RiskAnalysisRecord = {
  id: analysisId,
  createdAt: '2026-01-01T00:00:00.000Z',
  analyzedAt: '2026-01-01T00:00:00.000Z',
  methodologyVersion: '1.0.0',
  geometryHash: 'hash',
  requestedLayerIds: ['icmbio_embargos'],
  target: {
    areaId,
    mode: 'area',
    areaName: 'Área de teste',
    origin: 'drawn',
    areaHa: 10,
    bbox: [-63, -10, -62, -9],
    carCode: null,
  },
  summary: {
    score: null,
    severity: 'inconclusive',
    completeness: 'partial',
    evaluatedLayerCount: 1,
    requestedLayerCount: 1,
    layersWithOverlaps: 0,
    totalEvidenceCount: 0,
    totalAffectedAreaHa: 0,
    totalAffectedPct: 0,
    headline: 'Análise inconclusiva.',
    confidenceNote: 'Cobertura parcial.',
  },
  scoreBreakdown: [],
  layers: [],
  evidences: { type: 'FeatureCollection', features: [] },
  datasetEditions: [],
};
