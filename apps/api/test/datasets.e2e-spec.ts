import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';

describe('Datasets API (e2e)', () => {
  const query = vi.fn();
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseService)
      .useValue({ query, checkPostgis: vi.fn() })
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  beforeEach(() => {
    query.mockReset();
  });
  afterAll(async () => app?.close());

  it('returns lineage as JSON and normalizes the scope filter', async () => {
    const date = new Date('2026-12-28T14:30:00.000Z');
    query.mockResolvedValueOnce({
      rows: [
        {
          id: 'edition-id',
          datasetKey: 'icmbio_embargos',
          scopeKey: 'BR',
          accessMode: 'wfs_on_demand',
          status: 'verified',
          collectedAt: date,
          publishedAt: null,
          updatedAt: date,
        },
      ],
    });
    const response = await app.inject({
      method: 'GET',
      url: '/datasets?datasetKey=%20icmbio_embargos%20&scopeKey=br&accessMode=wfs_on_demand&status=verified',
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe(
      'application/json; charset=utf-8',
    );
    expect(response.json()).toEqual({
      count: 1,
      editions: [
        {
          id: 'edition-id',
          datasetKey: 'icmbio_embargos',
          scopeKey: 'BR',
          accessMode: 'wfs_on_demand',
          status: 'verified',
          collectedAt: date.toISOString(),
          publishedAt: null,
          updatedAt: date.toISOString(),
        },
      ],
    });
    expect(query).toHaveBeenCalledWith(expect.any(String), [
      'icmbio_embargos',
      'BR',
      'wfs_on_demand',
      'verified',
    ]);
  });

  it('returns an empty run list with the default limit', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    const response = await app.inject({ method: 'GET', url: '/datasets/runs' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ count: 0, runs: [] });
    expect(query).toHaveBeenCalledWith(expect.any(String), [null, null, 20]);
  });

  it('returns a degraded quality report with HTTP 200', async () => {
    const geometry = {
      total: 0,
      empty: 0,
      invalid: 0,
      wrong_srid: 0,
      wrong_type: 0,
      non_positive_area: 0,
    };
    query
      .mockResolvedValueOnce({ rows: [{ ...geometry, duplicates: 0 }] })
      .mockResolvedValueOnce({ rows: [geometry] })
      .mockResolvedValueOnce({
        rows: [
          {
            municipalities_geom_gist: true,
            areas_of_interest_geom_gist: false,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [{ actual_groups: 0, missing_editions: 0, mismatched_counts: 0 }],
      });
    const response = await app.inject({
      method: 'GET',
      url: '/datasets/quality',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: 'degraded',
      passedChecks: 3,
      totalChecks: 4,
      checkedAt: expect.stringMatching(/^\d{4}.*Z$/u),
      checks: [
        { code: 'municipalities_geometry_integrity', status: 'pass' },
        { code: 'areas_geometry_integrity', status: 'pass' },
        { code: 'spatial_indexes_present', status: 'fail' },
        { code: 'lineage_count_consistency', status: 'pass' },
      ],
    });
  });

  it.each<unknown[]>([
    ['/datasets?unexpected=1'],
    ['/datasets?datasetKey=a&datasetKey=b'],
    ['/datasets?scopeKey=RO%00'],
    ['/datasets?accessMode=wfs'],
    ['/datasets/runs?limit=101'],
    ['/datasets/runs?limit=1&limit=2'],
    ['/datasets/runs?status=failed%00'],
    ['/datasets/quality?unexpected=1'],
    ['/datasets/quality?a=1&a=2'],
    ['/datasets/quality?x=%00'],
  ])('rejects %s before querying the database', async (url) => {
    const response = await app.inject({ method: 'GET', url: url as string });
    expect(response.statusCode).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it.each<unknown[]>([
    ['/datasets'],
    ['/datasets/runs'],
    ['/datasets/quality'],
  ])('masks database errors for %s', async (url) => {
    query.mockRejectedValueOnce(new Error('private database details'));
    const response = await app.inject({ method: 'GET', url: url as string });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      message: 'Database service temporarily unavailable',
    });
    expect(response.body).not.toContain('private database details');
  });
});
