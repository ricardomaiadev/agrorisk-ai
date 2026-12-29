import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';
import { LayersWfsClient } from '../src/layers/layers.wfs.js';
import { insertRiskAnalysisSql } from '../src/reports/reports.sql.js';

const path = '/risk/analyses';
const id = 'b436f451-8b59-438b-8a67-5d3257fffeb5';
const secondId = 'c436f451-8b59-438b-8a67-5d3257fffeb5';
const areaId = 'a436f451-8b59-438b-8a67-5d3257fffeb5';
const comparePath = `${path}/compare?baseId=${id}&targetId=${secondId}`;
const bbox = [-64, -10, -63, -9];
const analyzedAt = '2026-01-02T00:00:00.000Z';
const jsonType = 'application/json; charset=utf-8';
const body = { areaId, layerIds: ['icmbio_embargos'] };
const summaryRow = {
  id,
  created_at: new Date(analyzedAt),
  analyzed_at: new Date(analyzedAt),
  methodology_version: '1.0.0',
  geometry_hash: 'a'.repeat(64),
  requested_layer_ids: body.layerIds,
  area_id: areaId,
  target_mode: 'area',
  target_name: 'Fazenda',
  target_origin: 'car_official',
  target_car_code: 'RO-123',
  target_area_ha: 100,
  target_bbox: bbox,
  score: 0,
  severity: 'none',
  completeness: 'complete',
  evaluated_layer_count: 1,
  requested_layer_count: 1,
  layers_with_overlaps: 0,
  total_evidence_count: 0,
  total_affected_area_ha: 0,
  total_affected_pct: 0,
  headline: 'Resumo',
  confidence_note: null,
};
const detailRow = {
  ...summaryRow,
  score_breakdown: [],
  layers_snapshot: [],
  evidences_snapshot: { type: 'FeatureCollection', features: [] },
  dataset_editions_snapshot: [],
};
const targetRow = {
  id: areaId,
  name: 'Fazenda',
  origin: 'car_official',
  car_code: 'RO-123',
  area_ha: 100,
  bbox,
  geom_4674_json:
    '{"type":"MultiPolygon","coordinates":[[[[-64,-10],[-63,-10],[-63,-9],[-64,-10]]]]}',
};

describe('Risk analyses and reports API (e2e)', () => {
  const query = vi.fn();
  const fetchFeatures = vi.fn();
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseService)
      .useValue({ query, checkPostgis: vi.fn() })
      .overrideProvider(LayersWfsClient)
      .useValue({ fetchFeatures })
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
    fetchFeatures.mockReset();
    fetchFeatures.mockResolvedValue({
      features: [],
      matchedCount: 0,
      fetchedAt: analyzedAt,
      cached: false,
    });
  });

  afterAll(async () => app?.close());

  it('creates an analysis, using the saved geometry and CAR code from the risk analysis', async () => {
    query
      .mockResolvedValueOnce({ rows: [targetRow] })
      .mockResolvedValueOnce({ rows: [] })
      .mockImplementationOnce((sql: string, params: string[]) => {
        expect(sql).toBe(insertRiskAnalysisSql);
        expect(params[4]).toBe('RO-123');
        expect(params[7]).toBe(targetRow.geom_4674_json);
        expect(params[8]).toMatch(/^[a-f0-9]{64}$/u);
        return Promise.resolve({
          rows: [
            {
              ...detailRow,
              geometry_hash: params[8],
              layers_snapshot: JSON.parse(params[23]),
              evidences_snapshot: JSON.parse(params[24]),
            },
          ],
        });
      });
    const response = await app.inject({
      method: 'POST',
      url: path,
      payload: body,
    });
    expect(response.statusCode).toBe(201);
    expect(response.headers['content-type']).toBe(jsonType);
    expect(response.json()).toMatchObject({
      id,
      requestedLayerIds: body.layerIds,
      target: { areaId, carCode: 'RO-123', mode: 'area', bbox },
      layers: [{ layerId: 'icmbio_embargos', status: 'evaluated' }],
      evidences: { type: 'FeatureCollection', features: [] },
      datasetEditions: [],
    });
  });

  it('lists summaries with the total count, and returns a full record on detail', async () => {
    query
      .mockResolvedValueOnce({
        rows: [
          {
            total_count: '2',
            items: [{ ...summaryRow, dataset_edition_count: 0 }],
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [detailRow] });
    const page = await app.inject({
      method: 'GET',
      url: `${path}?areaId=${areaId}&limit=1`,
    });
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-type']).toBe(jsonType);
    expect(page.json()).toMatchObject({
      count: 1,
      totalCount: 2,
      limit: 1,
      offset: 0,
      items: [{ id, datasetEditionCount: 0 }],
    });
    expect(page.json().items[0]).not.toHaveProperty('evidences');
    const detail = await app.inject({ method: 'GET', url: `${path}/${id}` });
    expect(detail.statusCode).toBe(200);
    expect(detail.headers['content-type']).toBe(jsonType);
    expect(detail.json()).toMatchObject({
      id,
      evidences: detailRow.evidences_snapshot,
    });
  });

  it('routes /compare before /:id and honors the requested base and target regardless of row order', async () => {
    query.mockResolvedValueOnce({
      rows: [{ ...detailRow, id: secondId, score: 25 }, detailRow],
    });
    const response = await app.inject({ method: 'GET', url: comparePath });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe(jsonType);
    expect(response.json()).toMatchObject({
      base: { id },
      target: { id: secondId },
      sameArea: true,
      geometryChanged: false,
      summaryDelta: { scoreDelta: 25 },
      evidenceDiff: { unchangedCount: 0 },
      warnings: [],
    });
  });

  it.each([
    ['', 'json', jsonType, '{"schemaVersion":"1.0.0"'],
    ['?format=json', 'json', jsonType, '{"schemaVersion":"1.0.0"'],
    [
      '?format=csv',
      'csv',
      'text/csv; charset=utf-8',
      '\uFEFFrow_type,analysis_id,',
    ],
    [
      '?format=md',
      'md',
      'text/markdown; charset=utf-8',
      '# Relatório de risco socioambiental',
    ],
  ])(
    'downloads the requested format %s with its exact headers',
    async (search, format, contentType, prefix) => {
      query.mockResolvedValueOnce({ rows: [detailRow] });
      const response = await app.inject({
        method: 'GET',
        url: `${path}/${id}/report${search}`,
      });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toBe(contentType);
      expect(response.headers['content-disposition']).toBe(
        `attachment; filename="agrorisk-relatorio-${id.slice(0, 8)}.${format}"`,
      );
      expect(response.body.startsWith(prefix)).toBe(true);
    },
  );

  it('deletes an analysis and returns no payload', async () => {
    query
      .mockResolvedValueOnce({ rows: [{ id }] })
      .mockResolvedValueOnce({ rows: [] });
    const response = await app.inject({
      method: 'DELETE',
      url: `${path}/${id}`,
    });
    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expect(
      (await app.inject({ method: 'GET', url: `${path}/${id}` })).statusCode,
    ).toBe(404);
  });

  it.each([
    ['POST', `${path}?extra=1`],
    ['GET', `${path}?limit=2&limit=3`],
    ['GET', `${path}?severity=low%00`],
    ['GET', `${path}?to=2026-02-30`],
    ['GET', `${path}?extra=1`],
    ['GET', `${path}/compare?baseId=${id}&targetId=${id.toUpperCase()}`],
    ['GET', `${path}/compare?baseId=${id}`],
    ['GET', comparePath + '&targetId=' + secondId],
    ['GET', `${path}/bad-id`],
    ['GET', `${path}/${id}?extra=1`],
    ['GET', `${path}/${id}/report?format=md%00`],
    ['GET', `${path}/${id}/report?format=xml`],
    ['GET', `${path}/${id}/report?other=csv`],
    ['GET', `${path}/bad-id/report`],
    ['DELETE', `${path}/${id}?extra=1`],
    ['DELETE', `${path}/${id}%00`],
  ] as const)(
    'rejects invalid input without accessing the database for %s %s',
    async (method, url) => {
      expect((await app.inject({ method, url })).statusCode).toBe(400);
      expect(query).not.toHaveBeenCalled();
    },
  );

  it('rejects an invalid creation body without accessing sources', async () => {
    const response = await app.inject({
      method: 'POST',
      url: path,
      payload: { areaId: areaId + '\0' },
    });
    expect(response.statusCode).toBe(400);
    expect(query).not.toHaveBeenCalled();
    expect(fetchFeatures).not.toHaveBeenCalled();
  });

  it.each([
    ['GET', comparePath],
    ['GET', `${path}/${id}`],
    ['GET', `${path}/${id}/report`],
    ['DELETE', `${path}/${id}`],
    ['POST', path],
  ] as const)(
    'returns 404 for a missing analysis or area on %s %s',
    async (method, url) => {
      query.mockResolvedValue({ rows: [] });
      const response = await app.inject({
        method,
        url,
        ...(method === 'POST' ? { payload: body } : {}),
      });
      expect(response.statusCode).toBe(404);
    },
  );

  it.each([
    ['POST', path],
    ['GET', path],
    ['GET', comparePath],
    ['GET', `${path}/${id}`],
    ['GET', `${path}/${id}/report`],
    ['DELETE', `${path}/${id}`],
  ] as const)(
    'returns a generic 503 for DB failures on %s %s',
    async (method, url) => {
      query.mockRejectedValue(new Error('private database details'));
      const response = await app.inject({
        method,
        url,
        ...(method === 'POST' ? { payload: body } : {}),
      });
      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({
        message: 'Database service temporarily unavailable',
      });
      expect(response.body).not.toContain('private database details');
    },
  );
});
