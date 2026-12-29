import type {
  RiskEvidenceFeature,
  RiskLayerResult,
} from '../risk/risk.service.js';
import { compareRiskAnalyses } from './reports.compare.js';
import type {
  DatasetEditionSnapshot,
  RiskAnalysisRecord,
} from './reports.service.js';

const time = '2026-01-02T00:00:00.000Z';
function record(id: string): RiskAnalysisRecord {
  return {
    id,
    createdAt: time,
    analyzedAt: time,
    geometryHash: 'same',
    methodologyVersion: '1.0.0',
    requestedLayerIds: ['icmbio_embargos', 'inpe_deter_amz'],
    target: {
      mode: 'area',
      areaId: 'area',
      areaName: null,
      origin: 'drawn',
      carCode: null,
      areaHa: 100,
      bbox: [-64, -10, -63, -9],
    },
    summary: {
      score: 10,
      severity: 'low',
      completeness: 'complete',
      evaluatedLayerCount: 2,
      requestedLayerCount: 2,
      layersWithOverlaps: 1,
      totalEvidenceCount: 2,
      totalAffectedAreaHa: 5,
      totalAffectedPct: 5,
      headline: 'Resumo',
      confidenceNote: null,
    },
    scoreBreakdown: [],
    layers: [],
    evidences: { type: 'FeatureCollection', features: [] },
    datasetEditions: [],
  };
}

function evidence(
  evidenceId: string,
  overlapAreaHa: number,
  title = 'Título',
  status = 'Ativo',
): RiskEvidenceFeature {
  return {
    id: evidenceId,
    type: 'Feature',
    bbox: [-64, -10, -63, -9],
    geometry: {
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [-64, -10],
            [-63, -10],
            [-63, -9],
            [-64, -10],
          ],
        ],
      ],
    },
    properties: {
      evidenceId,
      layerId: 'icmbio_embargos',
      layerShortName: 'Embargos',
      featureKey: evidenceId,
      title,
      subtitle: null,
      category: null,
      status,
      referenceDate: null,
      overlapAreaHa,
      overlapPct: 10,
      featureAreaHa: 100,
      attributes: {},
    },
  };
}

function edition(
  scopeKey: string,
  overrides: Partial<DatasetEditionSnapshot> = {},
): DatasetEditionSnapshot {
  return {
    id: scopeKey,
    datasetKey: 'ibge_municipalities',
    scopeKey,
    edition: '2024',
    accessMode: 'postgis_reference',
    sourceName: 'IBGE',
    sourceUrl: 'https://example.com',
    sourceChecksum: null,
    status: 'published',
    validatedFeatureCount: 50,
    collectedAt: time,
    publishedAt: time,
    updatedAt: time,
    ...overrides,
  };
}

function layer(
  layerId: RiskLayerResult['layerId'],
  overlapAreaHa: number,
): RiskLayerResult {
  return {
    layerId,
    overlapAreaHa,
    layerName: layerId,
    shortName: layerId,
    agency: 'ICMBio',
    attribution: 'ICMBio',
    status: 'evaluated',
    coverageStatus: 'full',
    truncated: false,
    matchedCount: 1,
    fetchedFeatureCount: 1,
    intersectedFeatureCount: 1,
    invalidGeometriesSkipped: 0,
    overlapPct: overlapAreaHa,
    layerSeverity: 'low',
    points: 5,
    cached: false,
    fetchedAt: time,
    message: null,
  };
}

describe('compareRiskAnalyses', () => {
  it('compares evidence by ID and sorts every change group by magnitude and ID', () => {
    const base = record('base');
    const target = record('target');
    base.layers = [layer('icmbio_embargos', 10)];
    target.layers = [layer('icmbio_embargos', 10)];
    base.evidences.features = [
      evidence('remove-z', 1),
      evidence('remove-a', 1),
      evidence('remove-high', 8),
      evidence('title', 5),
      evidence('status', 5),
      evidence('threshold', 2),
      evidence('near', 2),
      evidence('big', 10),
    ];
    target.evidences.features = [
      evidence('add-z', 2),
      evidence('add-a', 2),
      evidence('add-high', 5),
      evidence('title', 5, 'Novo título'),
      evidence('status', 5, 'Título', 'Inativo'),
      evidence('threshold', 2.01),
      evidence('near', 2.009),
      evidence('big', 5),
    ];
    const comparison = compareRiskAnalyses(base, target);
    const { added, removed, changed, unchangedCount } = comparison.evidenceDiff;
    expect(added.map((item) => item.evidenceId)).toEqual([
      'add-high',
      'add-a',
      'add-z',
    ]);
    expect(removed.map((item) => item.evidenceId)).toEqual([
      'remove-high',
      'remove-a',
      'remove-z',
    ]);
    expect(changed.map((item) => item.evidenceId)).toEqual([
      'big',
      'threshold',
      'status',
      'title',
    ]);
    expect(changed[0].overlapAreaHaDelta).toBe(-5);
    expect(unchangedCount).toBe(1);
  });

  it('compares layer unions and editions and reports all compatibility warnings', () => {
    const base = record('base');
    const target = record('target');
    target.analyzedAt = '2026-01-01T00:00:00.000Z';
    target.target.areaId = 'different';
    target.target.areaHa = 103.23456;
    target.geometryHash = 'different';
    Object.assign(target, { methodologyVersion: '2.0.0' });
    base.summary.completeness = 'partial';
    Object.assign(target.summary, {
      score: null,
      completeness: 'insufficient',
      severity: 'inconclusive',
      totalAffectedAreaHa: 7,
      totalAffectedPct: 8,
      totalEvidenceCount: 3,
      layersWithOverlaps: 2,
    });
    base.layers = [layer('inpe_deter_amz', 5), layer('icmbio_embargos', 3)];
    target.layers = [
      layer('icmbio_ucs_federais', 2),
      layer('icmbio_embargos', 6),
    ];
    target.requestedLayerIds = ['icmbio_ucs_federais', 'icmbio_embargos'];
    base.datasetEditions = [
      edition('AC'),
      edition('RO'),
      edition('SC'),
      edition('SP'),
    ];
    target.datasetEditions = [
      edition('MT'),
      edition('RO', { sourceChecksum: 'changed' }),
      edition('SC', { updatedAt: '2026-01-03T00:00:00.000Z' }),
      edition('SP', { edition: '2025' }),
    ];

    const comparison = compareRiskAnalyses(base, target);
    expect(comparison).toMatchObject({
      base: { id: 'base', datasetEditionCount: 4 },
      target: { id: 'target' },
      sameArea: false,
      geometryChanged: true,
      areaDeltaHa: 3.2346,
      methodologyChanged: true,
      layersChanged: true,
      summaryDelta: {
        scoreDelta: null,
        severityChanged: true,
        completenessChanged: true,
        totalAffectedAreaHaDelta: 2,
        totalAffectedPctDelta: 3,
        totalEvidenceCountDelta: 1,
        layersWithOverlapsDelta: 1,
      },
    });
    expect(
      comparison.layerDeltas.map(({ layerId, overlapAreaHaDelta }) => [
        layerId,
        overlapAreaHaDelta,
      ]),
    ).toEqual([
      ['icmbio_embargos', 3],
      ['icmbio_ucs_federais', null],
      ['inpe_deter_amz', null],
    ]);
    expect(
      comparison.datasetEditionChanges.map(({ scopeKey, changeType }) => [
        scopeKey,
        changeType,
      ]),
    ).toEqual([
      ['AC', 'removed'],
      ['MT', 'added'],
      ['RO', 'updated'],
      ['SC', 'updated'],
      ['SP', 'updated'],
    ]);
    expect(comparison.warnings).toHaveLength(9);
  });

  it('treats unavailable layers as non-comparable without reporting false reductions or removed evidences', () => {
    const base = record('base');
    const target = record('target');
    base.layers = [layer('icmbio_embargos', 10)];
    target.layers = [{ ...layer('icmbio_embargos', 0), status: 'unavailable' }];
    base.evidences.features = [evidence('emb-1', 10)];
    target.evidences.features = [];
    const comparison = compareRiskAnalyses(base, target);
    expect(comparison.layerDeltas[0]).toMatchObject({
      layerId: 'icmbio_embargos',
      pointsDelta: null,
      overlapAreaHaDelta: null,
      overlapPctDelta: null,
      evidenceCountDelta: null,
    });
    expect(comparison.evidenceDiff.removed).toEqual([]);
    expect(comparison.warnings.some((w) => w.includes('não avaliadas'))).toBe(
      true,
    );
  });

  it('treats matching direct geometries and reordered layer IDs as equivalent', () => {
    const base = record('base');
    const target = record('target');
    for (const analysis of [base, target]) {
      Object.assign(analysis.target, { mode: 'geometry', areaId: null });
    }
    target.requestedLayerIds.reverse();
    target.summary.score = 12;
    expect(compareRiskAnalyses(base, target)).toMatchObject({
      sameArea: true,
      geometryChanged: false,
      layersChanged: false,
      warnings: [],
      summaryDelta: { scoreDelta: 2 },
    });
  });
});
