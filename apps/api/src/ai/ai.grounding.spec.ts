import { describe, expect, it } from 'vitest';
import { compareRiskAnalyses } from '../reports/reports.compare.js';
import type { RiskAnalysisRecord } from '../reports/reports.service.js';
import {
  buildEvidencePacket,
  insufficientEvidenceNotice,
} from './ai.grounding.js';

const date = '2026-01-01T00:00:00.000Z';
const bbox: RiskAnalysisRecord['target']['bbox'] = [-63, -10, -62, -9];
const layerId = 'icmbio_embargos';
const feature: RiskAnalysisRecord['evidences']['features'][number] = {
  type: 'Feature',
  id: 'fixture',
  bbox,
  geometry: {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [-63, -10],
          [-62, -10],
          [-62, -9],
          [-63, -10],
        ],
      ],
    ],
  },
  properties: {
    evidenceId: 'fixture',
    layerId,
    layerShortName: 'Embargos',
    featureKey: 'fixture',
    title: 'Auto de embargo',
    subtitle: null,
    category: null,
    status: null,
    referenceDate: null,
    overlapAreaHa: 1,
    overlapPct: 10,
    featureAreaHa: 2,
    attributes: {},
  },
};
const record: RiskAnalysisRecord = {
  id: 'abcdef01-1111-4111-8111-111111111111',
  createdAt: date,
  analyzedAt: date,
  methodologyVersion: '1.0.0',
  geometryHash: 'geom',
  requestedLayerIds: [layerId],
  target: {
    mode: 'geometry',
    areaId: null,
    areaName: null,
    origin: null,
    carCode: null,
    areaHa: 10,
    bbox,
  },
  summary: {
    score: 12,
    severity: 'low',
    completeness: 'partial',
    evaluatedLayerCount: 1,
    requestedLayerCount: 1,
    layersWithOverlaps: 1,
    totalEvidenceCount: 30,
    totalAffectedAreaHa: 1,
    totalAffectedPct: 10,
    headline: 'Sobreposição confirmada.',
    confidenceNote: 'Cobertura incompleta.',
  },
  scoreBreakdown: [
    {
      code: 'embargo_overlap',
      layerId,
      label: 'Embargo',
      points: 12,
      rationale: 'Sobreposição confirmada.',
    },
  ],
  layers: [
    {
      layerId,
      layerName: 'Embargos ICMBio',
      shortName: 'Embargos',
      agency: 'ICMBio',
      attribution: 'ICMBio',
      status: 'evaluated',
      coverageStatus: 'partial',
      truncated: true,
      matchedCount: 30,
      fetchedFeatureCount: 30,
      intersectedFeatureCount: 30,
      invalidGeometriesSkipped: 2,
      overlapAreaHa: 1,
      overlapPct: 10,
      layerSeverity: 'low',
      points: 12,
      cached: false,
      fetchedAt: date,
      message: 'Cobertura parcial da fonte.',
    },
  ],
  evidences: {
    type: 'FeatureCollection',
    features: Array.from({ length: 30 }, (_, i) => ({
      ...feature,
      properties: {
        ...feature.properties,
        evidenceId: String(29 - i).padStart(2, '0'),
        overlapAreaHa: i === 0 ? 2 : 1,
      },
    })),
  },
  datasetEditions: [
    {
      id: 'ed',
      datasetKey: 'embargos',
      scopeKey: 'BR',
      edition: '2026',
      sourceName: 'ICMBio',
      accessMode: 'wfs_on_demand',
      status: 'verified',
      sourceUrl: 'https://example.test',
      sourceChecksum: null,
      validatedFeatureCount: 30,
      collectedAt: date,
      publishedAt: null,
      updatedAt: date,
    },
  ],
};

describe('AI evidence packet', () => {
  it('orders and bounds citations without changing feature order, keeping the map focus', () => {
    const packet = buildEvidencePacket(record);
    const evidence = packet.citations.filter(({ kind }) => kind === 'evidence');
    expect(evidence).toHaveLength(25);
    expect(evidence.slice(0, 3).map(({ id }) => id)).toEqual([
      'evidence:29',
      'evidence:00',
      'evidence:01',
    ]);
    expect(evidence.at(-1)?.id).toBe('evidence:23');
    expect(evidence[0]).toMatchObject({ evidenceId: '29', bbox, layerId });
    expect(record.evidences.features[1].properties.evidenceId).toBe('28');
    expect([...packet.citationMap.keys()]).toEqual(
      packet.citations.map(({ id }) => id),
    );
    expect(
      packet.citationMap.has('factor:embargo_overlap:icmbio_embargos'),
    ).toBe(true);
    expect(
      JSON.parse(packet.citationMap.get('methodology:1.0.0')!.excerpt),
    ).toMatchObject({ maxScore: 100, multiLayerBonus: 10 });
    expect(
      JSON.parse(packet.citationMap.get('edition:embargos:BR:2026')!.excerpt),
    ).toMatchObject({ accessMode: 'wfs_on_demand', sourceName: 'ICMBio' });
  });

  it('preserves coverage and comparison warnings and omits non-comparable deltas from the citation', () => {
    const base = {
      ...record,
      id: 'abcdef02-1111-4111-8111-111111111111',
      layers: [],
    };
    const comparison = compareRiskAnalyses(base, record);
    const packet = buildEvidencePacket(record, comparison);
    expect(packet.hasInsufficientEvidence).toBe(true);
    expect(packet.coverageAndLimitations).toEqual(
      expect.arrayContaining([
        'Cobertura incompleta.',
        'Cobertura parcial da fonte.',
        insufficientEvidenceNotice,
        ...comparison.warnings,
      ]),
    );
    expect(packet.coverageAndLimitations.join(' ')).toContain(
      'geometrias inválidas ignoradas: 2',
    );
    const excerpt = packet.citationMap.get(
      'comparison:abcdef01:abcdef02',
    )!.excerpt;
    expect(JSON.parse(excerpt)).toMatchObject({
      layerDeltas: [],
      nonComparableLayers: ['Embargos'],
      scoreDelta: 0,
    });
  });
});
