import {
  areasQualitySql,
  buildDataQualityReport,
  lineageConsistencySql,
  municipalitiesQualitySql,
  runDataQualityChecks,
  spatialIndexesSql,
} from './datasets.quality.js';

const checkedAt = '2026-12-28T12:00:00.000Z';
const areas = {
  total: 0,
  empty: 0,
  invalid: 0,
  wrong_srid: 0,
  wrong_type: 0,
  non_positive_area: 0,
};
const municipalities = { ...areas, total: 52, duplicates: 0 };
const indexes = {
  municipalities_geom_gist: true,
  areas_of_interest_geom_gist: true,
};
const lineage = { actual_groups: 1, missing_editions: 0, mismatched_counts: 0 };
const checks = [
  'municipalities_geometry_integrity',
  'areas_geometry_integrity',
  'spatial_indexes_present',
  'lineage_count_consistency',
];

describe('data quality', () => {
  it('produces a healthy report when all checks pass, including an empty areas table', () => {
    const report = buildDataQualityReport({
      municipalities,
      areas,
      indexes,
      lineage,
      checkedAt,
    });
    expect(report).toMatchObject({
      status: 'healthy',
      checkedAt,
      totalChecks: 4,
      passedChecks: 4,
    });
    expect(report.checks.map(({ code }) => code)).toEqual(checks);
    expect(report.checks.map(({ status }) => status)).toEqual([
      'pass',
      'pass',
      'pass',
      'pass',
    ]);
    expect(report.checks.map(({ details }) => details)).toEqual([
      municipalities,
      areas,
      indexes,
      lineage,
    ]);
  });

  it('reports duplicates, non-positive area, missing GiST indexes, and lineage mismatches', () => {
    const report = buildDataQualityReport({
      municipalities: { ...municipalities, duplicates: 1 },
      areas: { ...areas, total: 1, non_positive_area: 1 },
      indexes: { ...indexes, areas_of_interest_geom_gist: false },
      lineage: {
        ...lineage,
        actual_groups: 2,
        missing_editions: 1,
        mismatched_counts: 1,
      },
      checkedAt,
    });
    expect(report).toMatchObject({
      status: 'degraded',
      checkedAt,
      totalChecks: 4,
      passedChecks: 0,
    });
    expect(report.checks.map(({ status }) => status)).toEqual([
      'fail',
      'fail',
      'fail',
      'fail',
    ]);
  });

  it.each<unknown[]>([
    ['empty'],
    ['invalid'],
    ['wrong_srid'],
    ['wrong_type'],
    ['non_positive_area'],
  ])('degrades each geometry check for %s', (issue) => {
    const field = issue as string;
    const report = buildDataQualityReport({
      municipalities: { ...municipalities, [field]: 1 },
      areas: { ...areas, [field]: 1 },
      indexes,
      lineage,
      checkedAt,
    });
    expect(report.passedChecks).toBe(2);
    expect(report.checks.map(({ status }) => status)).toEqual([
      'fail',
      'fail',
      'pass',
      'pass',
    ]);
  });

  it('executes the shared read-only queries and records an ISO timestamp', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [municipalities] })
      .mockResolvedValueOnce({ rows: [areas] })
      .mockResolvedValueOnce({ rows: [indexes] })
      .mockResolvedValueOnce({ rows: [lineage] });
    const report = await runDataQualityChecks({ query });
    expect(query.mock.calls).toEqual([
      [municipalitiesQualitySql],
      [areasQualitySql],
      [spatialIndexesSql],
      [lineageConsistencySql],
    ]);
    expect(report).toMatchObject({ status: 'healthy', passedChecks: 4 });
    expect(new Date(report.checkedAt).toISOString()).toBe(report.checkedAt);
  });
});
