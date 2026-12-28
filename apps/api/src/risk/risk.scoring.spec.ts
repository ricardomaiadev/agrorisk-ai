import type { LayerId } from '../layers/layers.catalog.js';
import {
  aggregateRisk,
  computeCompleteness,
  normalizeRiskText,
  scoreLayer,
  type RiskScoreFactor,
} from './risk.scoring.js';

const fullLayer = {
  status: 'evaluated',
  coverageStatus: 'full',
  truncated: false,
  invalidGeometriesSkipped: 0,
} as const;

const embargo: RiskScoreFactor = {
  layerId: 'icmbio_embargos',
  code: 'icmbio_embargos',
  label: 'Embargo',
  points: 50,
  rationale: 'Sobreposição confirmada.',
};
const uc: RiskScoreFactor = {
  ...embargo,
  layerId: 'icmbio_ucs_federais',
  points: 45,
};

describe('risk scoring', () => {
  it('normalizes Portuguese diacritics and case', () => {
    expect(normalizeRiskText('Área de PROTEÇÃO Integral')).toBe(
      'area de protecao integral',
    );
  });

  it.each<unknown[]>([
    ['icmbio_embargos', 0, 100, 1, false, 0, 'none'],
    ['icmbio_embargos', 49.99, 9.99, 1, false, 38, 'high'],
    ['icmbio_embargos', 50, 0.1, 1, false, 35, 'critical'],
    ['icmbio_embargos', 1, 10, 1, false, 38, 'critical'],
    ['icmbio_embargos', 1, 100, 1, false, 50, 'critical'],
    ['icmbio_ucs_federais', 0, 10, 1, true, 0, 'none'],
    ['icmbio_ucs_federais', 99.99, 9.99, 1, true, 32, 'high'],
    ['icmbio_ucs_federais', 1, 10, 1, true, 33, 'critical'],
    ['icmbio_ucs_federais', 100, 0.1, 1, true, 30, 'critical'],
    ['icmbio_ucs_federais', 1, 100, 1, true, 45, 'critical'],
    ['icmbio_ucs_federais', 1, 4.99, 1, false, 16, 'low'],
    ['icmbio_ucs_federais', 1, 5, 1, false, 16, 'medium'],
    ['icmbio_ucs_federais', 1, 25, 1, false, 20, 'high'],
    ['icmbio_ucs_federais', 1, 100, 1, false, 30, 'high'],
    ['inpe_deter_amz', 0, 100, 5, false, 0, 'none'],
    ['inpe_deter_amz', 1, 0.99, 1, false, 15, 'low'],
    ['inpe_deter_amz', 1, 1, 1, false, 15, 'medium'],
    ['inpe_deter_amz', 1, 0.1, 2, false, 15, 'medium'],
    ['inpe_deter_amz', 1, 0.1, 3, false, 20, 'medium'],
    ['inpe_deter_amz', 1, 0.1, 5, false, 20, 'high'],
    ['inpe_deter_amz', 1, 10, 1, false, 18, 'high'],
    ['inpe_deter_amz', 1, 100, 5, false, 35, 'high'],
  ])(
    'scores %s at %s ha, %s%%, %s features and integral protection %s',
    (id, area, pct, count, integral, points, severity) => {
      expect(
        scoreLayer(id as LayerId, {
          overlapAreaHa: Number(area),
          overlapPct: Number(pct),
          intersectedFeatureCount: Number(count),
          hasProtecaoIntegral: Boolean(integral),
        }),
      ).toEqual({ points, layerSeverity: severity });
    },
  );

  it('reports each completeness level and accounts for every kind of gap', () => {
    expect(computeCompleteness([])).toBe('insufficient');
    expect(computeCompleteness([{ ...fullLayer, status: 'unavailable' }])).toBe(
      'insufficient',
    );
    expect(computeCompleteness([fullLayer, fullLayer])).toBe('complete');
    for (const gap of [
      { status: 'unavailable' },
      { status: 'outside_coverage' },
      { status: 'bbox_too_large' },
      { coverageStatus: 'partial' },
      { truncated: true },
      { invalidGeometriesSkipped: 1 },
    ] as const) {
      expect(computeCompleteness([fullLayer, { ...fullLayer, ...gap }])).toBe(
        'partial',
      );
    }
  });

  it('distinguishes a complete zero from an inconclusive result', () => {
    expect(aggregateRisk('complete', [])).toMatchObject({
      score: 0,
      severity: 'none',
      confidenceNote: null,
    });
    for (const completeness of ['partial', 'insufficient'] as const) {
      expect(aggregateRisk(completeness, [])).toMatchObject({
        score: null,
        severity: 'inconclusive',
        confidenceNote: expect.any(String),
      });
    }
  });

  it.each<unknown[]>([
    [1, 'low'],
    [24, 'low'],
    [25, 'medium'],
    [49, 'medium'],
    [50, 'high'],
    [74, 'high'],
    [75, 'critical'],
    [100, 'critical'],
  ])('assigns the correct final severity at %s points', (points, severity) => {
    expect(
      aggregateRisk('complete', [{ ...embargo, points: Number(points) }]),
    ).toMatchObject({ score: points, severity, confidenceNote: null });
  });

  it('records the bonus and applies the cap while retaining the partial confidence note', () => {
    expect(aggregateRisk('partial', [embargo, uc])).toMatchObject({
      score: 100,
      severity: 'critical',
      confidenceNote: expect.any(String),
      scoreBreakdown: [
        embargo,
        uc,
        {
          code: 'multi_layer_overlap',
          layerId: null,
          label: 'Risco composto (múltiplas camadas)',
          points: 10,
          rationale: expect.any(String),
        },
      ],
    });
    expect(aggregateRisk('complete', [uc, uc]).scoreBreakdown).toHaveLength(2);
  });
});
