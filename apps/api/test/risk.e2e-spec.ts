import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';
import { LayersWfsClient } from '../src/layers/layers.wfs.js';
import type { RiskAnalysisResponse } from '../src/risk/risk.service.js';

const areaId = 'b436f451-8b59-438b-8a67-5d3257fffeb5';
const ring = [
  [-64, -10],
  [-63, -10],
  [-63, -9],
  [-64, -10],
];
const geometry = { type: 'MultiPolygon', coordinates: [[ring]] };
const bbox = [-64, -10, -63, -9];
const targetRow = {
  area_ha: 100,
  bbox,
  geom_4674_json: JSON.stringify(geometry),
};

describe('Risk API (e2e)', () => {
  const query = vi.fn();
  const fetchMock = vi.fn<typeof fetch>();
  let app: NestFastifyApplication;
  let wfs: LayersWfsClient;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseService)
      .useValue({ query, checkPostgis: vi.fn() })
      .compile();
    wfs = module.get(LayersWfsClient);
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  beforeEach(() => {
    query.mockReset();
    fetchMock.mockReset();
    wfs.clearCache();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());
  afterAll(async () => app?.close());

  it('publishes the versioned methodology and all six bands without querying sources', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/risk/methodology',
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe(
      'application/json; charset=utf-8',
    );
    expect(response.json()).toMatchObject({
      version: '1.0.0',
      maxScore: 100,
      multiLayerBonus: 10,
      severityBands: [
        {
          severity: 'none',
          minScore: 0,
          maxScore: 0,
          label: 'Sem restrições detectadas',
          description: expect.any(String),
        },
        { severity: 'low', minScore: 1, maxScore: 24, label: 'Baixo' },
        { severity: 'medium', minScore: 25, maxScore: 49, label: 'Moderado' },
        { severity: 'high', minScore: 50, maxScore: 74, label: 'Alto' },
        { severity: 'critical', minScore: 75, maxScore: 100, label: 'Crítico' },
        {
          severity: 'inconclusive',
          minScore: null,
          maxScore: null,
          label: 'Inconclusivo',
        },
      ],
      layers: [
        {
          layerId: 'icmbio_ucs_federais',
          maxPoints: 45,
          summary: expect.any(String),
        },
        {
          layerId: 'icmbio_embargos',
          maxPoints: 50,
          summary: expect.any(String),
        },
        {
          layerId: 'inpe_deter_amz',
          maxPoints: 35,
          summary: expect.any(String),
        },
      ],
    });
    expect(query).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('serves clipped, sanitized evidence and retains an unavailable layer in a 200 response', async () => {
    const layerId = 'icmbio_embargos';
    query.mockResolvedValueOnce({ rows: [targetRow] }).mockResolvedValueOnce({
      rows: [
        {
          total_affected_area_ha: 30,
          total_affected_pct: 30,
          layer_stats: [
            {
              layer_id: layerId,
              valid_count: 1,
              overlap_area_ha: 30,
              overlap_pct: 30,
            },
          ],
          evidences: [
            {
              layer_id: layerId,
              idx: 0,
              output_geom: geometry,
              bbox,
              feature_area_ha: 110,
              overlap_area_ha: 30,
              overlap_pct: 30,
            },
          ],
        },
      ],
    });
    fetchMock
      .mockResolvedValueOnce(
        Response.json({
          type: 'FeatureCollection',
          numberMatched: 1,
          features: [
            {
              type: 'Feature',
              id: 'embargos.1',
              geometry,
              properties: {
                numero_emb: '0123',
                cpf_cnpj: '1234',
                autuado: 'Pessoa privada',
              },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(new Response('unavailable', { status: 503 }));

    const response = await app.inject({
      method: 'POST',
      url: '/risk/analyze',
      payload: { geometry, layerIds: [layerId, 'inpe_deter_amz'] },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe(
      'application/json; charset=utf-8',
    );
    const payload = response.json<RiskAnalysisResponse>();
    expect(payload).toMatchObject({
      methodologyVersion: '1.0.0',
      analyzedAt: expect.stringMatching(/^\d{4}.*Z$/u),
      target: {
        mode: 'geometry',
        areaId: null,
        areaName: null,
        origin: null,
        areaHa: 100,
        bbox,
      },
      summary: {
        score: 44,
        severity: 'medium',
        completeness: 'partial',
        evaluatedLayerCount: 1,
        requestedLayerCount: 2,
        totalEvidenceCount: 1,
        layersWithOverlaps: 1,
        totalAffectedAreaHa: 30,
        totalAffectedPct: 30,
        confidenceNote: expect.any(String),
      },
      scoreBreakdown: [{ layerId, points: 44 }],
      layers: [
        {
          layerId,
          status: 'evaluated',
          layerSeverity: 'critical',
          coverageStatus: 'full',
          fetchedFeatureCount: 1,
        },
        {
          layerId: 'inpe_deter_amz',
          status: 'unavailable',
          layerSeverity: null,
          message: expect.any(String),
        },
      ],
    });
    expect(payload.evidences).toEqual({
      type: 'FeatureCollection',
      bbox,
      features: [
        {
          type: 'Feature',
          id: 'icmbio_embargos:embargos.1',
          bbox,
          geometry,
          properties: {
            evidenceId: 'icmbio_embargos:embargos.1',
            layerId,
            layerShortName: 'Embargos ICMBio',
            featureKey: 'embargos.1',
            title: 'Embargo 0123',
            subtitle: null,
            category: null,
            status: null,
            referenceDate: null,
            featureAreaHa: 110,
            overlapAreaHa: 30,
            overlapPct: 30,
            attributes: { numero_emb: '0123' },
          },
        },
      ],
    });
    expect(response.body).not.toMatch(/cpf_cnpj|autuado|Pessoa privada/u);
  });

  it('returns empty evidence without bbox for a complete saved-area analysis', async () => {
    query.mockResolvedValueOnce({
      rows: [{ ...targetRow, id: areaId, name: 'Fazenda', origin: 'drawn' }],
    });
    fetchMock.mockResolvedValueOnce(
      Response.json({
        type: 'FeatureCollection',
        features: [],
        numberMatched: 0,
      }),
    );
    const response = await app.inject({
      method: 'POST',
      url: '/risk/analyze',
      payload: { areaId, layerIds: ['icmbio_embargos'] },
    });
    expect(response.statusCode).toBe(200);
    const result = response.json<RiskAnalysisResponse>();
    expect(result.target).toMatchObject({
      areaId,
      mode: 'area',
      areaName: 'Fazenda',
      origin: 'drawn',
    });
    expect(result.summary).toMatchObject({
      score: 0,
      severity: 'none',
      completeness: 'complete',
    });
    expect(result.evidences).toEqual({
      type: 'FeatureCollection',
      features: [],
    });
  });

  it.each<unknown[]>([
    [{}],
    [{ areaId, geometry }],
    [{ areaId: areaId + '\0' }],
    [{ areaId, extra: true }],
    [{ geometry: { type: 'MultiPolygon', coordinates: [] } }],
    [{ areaId, layerIds: [] }],
    [{ areaId, limitPerLayer: 201 }],
  ])('returns 400 without accessing data for %j', async (payload) => {
    const response = await app.inject({
      method: 'POST',
      url: '/risk/analyze',
      headers: { 'Content-Type': 'application/json' },
      payload: JSON.stringify(payload),
    });
    expect(response.statusCode).toBe(400);
    expect(query).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns 404 for a missing area, 400 for an invalid PostGIS target and a generic 503 for DB errors', async () => {
    query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce(new Error('private database details'));
    for (const [payload, code, message] of [
      [{ areaId }, 404, 'Area of interest not found'],
      [{ geometry }, 400, 'Invalid target geometry'],
      [{ geometry }, 503, 'Database service temporarily unavailable'],
    ] as const) {
      const response = await app.inject({
        method: 'POST',
        url: '/risk/analyze',
        payload,
      });
      expect(response.statusCode).toBe(code);
      expect(response.json()).toMatchObject({ message });
      expect(response.body).not.toContain('private database details');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
