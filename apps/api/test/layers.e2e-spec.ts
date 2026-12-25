import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';
import { LayersWfsClient } from '../src/layers/layers.wfs.js';

const path = '/layers/icmbio_embargos/features';
const bbox = '-64.5,-11.5,-62,-9.5';
const areaId = 'b436f451-8b59-438b-8a67-5d3257fffeb5';
const ring = [
  [-64, -10],
  [-63, -10],
  [-63, -9.5],
  [-64, -10],
];
const output = { type: 'MultiPolygon', coordinates: [[ring]] };

describe('Layers API (e2e)', () => {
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

  it('serves the public catalog with the three configured sources', async () => {
    const response = await app.inject({ method: 'GET', url: '/layers' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe(
      'application/json; charset=utf-8',
    );
    const payload: { layers: Record<string, unknown>[] } = response.json();
    expect(payload.layers).toMatchObject([
      {
        id: 'icmbio_ucs_federais',
        name: 'Unidades de Conservação Federais',
        shortName: 'UCs Federais',
        typeName: 'ICMBio:limiteucsfederais_a',
        category: 'conservation_unit',
        coverageScope: 'national',
        coverageBbox: [-73.991211, -34.011604, -25.290947, 5.271911],
        maxQuerySpanDeg: 8,
        defaultLimit: 100,
        maxLimit: 250,
        style: {
          fillColor: '#15803d',
          fillOpacity: 0.22,
          lineColor: '#166534',
          lineWidth: 1.6,
        },
      },
      {
        id: 'icmbio_embargos',
        name: 'Áreas Embargadas (ICMBio)',
        shortName: 'Embargos ICMBio',
        typeName: 'ICMBio:embargos_icmbio',
        category: 'embargo',
        coverageScope: 'national',
        coverageBbox: [-73.592972, -32.691593, -32.399632, 4.027117],
        maxQuerySpanDeg: 6,
        defaultLimit: 150,
        maxLimit: 300,
        style: {
          fillColor: '#dc2626',
          fillOpacity: 0.28,
          lineColor: '#991b1b',
          lineWidth: 1.6,
        },
      },
      {
        id: 'inpe_deter_amz',
        name: 'Alertas de Desmatamento DETER (Amazônia Legal)',
        shortName: 'DETER Amazônia',
        typeName: 'deter-amz:deter_amz',
        category: 'deforestation_alert',
        coverageScope: 'biome_legal_amazon',
        coverageBbox: [-73.666239, -18.036441, -44.000391, 5.011899],
        maxQuerySpanDeg: 3,
        defaultLimit: 100,
        maxLimit: 200,
        style: {
          fillColor: '#ea580c',
          fillOpacity: 0.3,
          lineColor: '#9a3412',
          lineWidth: 1.5,
        },
      },
    ]);
    for (const layer of payload.layers) {
      expect(Object.keys(layer).sort()).toEqual([
        'agency',
        'attribution',
        'category',
        'coverageBbox',
        'coverageLabel',
        'coverageScope',
        'defaultLimit',
        'description',
        'id',
        'license',
        'maxLimit',
        'maxQuerySpanDeg',
        'name',
        'nativeCrs',
        'protocol',
        'serviceUrl',
        'shortName',
        'style',
        'typeName',
      ]);
      expect(layer).toMatchObject({
        protocol: 'OGC WFS 2.0.0',
        nativeCrs: 'EPSG:4674',
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('delivers AOI overlap metrics in GeoJSON with privacy filtering and provenance', async () => {
    query
      .mockResolvedValueOnce({
        rows: [
          {
            id: areaId,
            bbox: [-64.5, -11.5, -62, -9.5],
            geom_4674_json: JSON.stringify(output),
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            idx: 0,
            output_geom: output,
            bbox: [-64, -10, -63, -9.5],
            feature_area_ha: 100,
            overlap_area_ha: 50,
            overlap_pct: 42,
            valid_count: 1,
          },
        ],
      });
    fetchMock.mockResolvedValueOnce(
      Response.json({
        type: 'FeatureCollection',
        numberMatched: 3,
        features: [
          {
            type: 'Feature',
            id: 'embargos_icmbio.785',
            geometry: { type: 'Polygon', coordinates: [ring] },
            properties: {
              numero_emb: '0123',
              nome_uc: 'Parque',
              cpf_cnpj: '001',
              autuado: 'Pessoa privada',
            },
          },
          {
            type: 'Feature',
            id: 'embargos_icmbio.786',
            geometry: null,
          },
        ],
      }),
    );
    const response = await app.inject({
      method: 'GET',
      url: `${path}?bbox=${bbox}&areaId=${areaId}&limit=2`,
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe(
      'application/geo+json; charset=utf-8',
    );
    expect(response.json()).toEqual({
      type: 'FeatureCollection',
      bbox: [-64, -10, -63, -9.5],
      metadata: {
        crs: 'EPSG:4326',
        layerId: 'icmbio_embargos',
        layerName: 'Áreas Embargadas (ICMBio)',
        agency: 'ICMBio / INDE',
        protocol: 'OGC WFS 2.0.0',
        attribution: 'ICMBio / INDE — Áreas Embargadas',
        count: 1,
        matchedCount: 3,
        truncated: true,
        sourceStatus: 'available',
        coverageStatus: 'full',
        sourceMessage: null,
        fetchedAt: expect.stringMatching(/^\d{4}.*Z$/u),
        cached: false,
        invalidGeometriesSkipped: 1,
        filters: { bbox: [-64.5, -11.5, -62, -9.5], areaId, limit: 2 },
      },
      features: [
        {
          type: 'Feature',
          id: 'icmbio_embargos:embargos_icmbio.785',
          geometry: output,
          properties: {
            layerId: 'icmbio_embargos',
            featureKey: 'embargos_icmbio.785',
            title: 'Embargo 0123',
            subtitle: 'Parque',
            category: null,
            status: null,
            stateAbbr: null,
            municipality: null,
            referenceDate: null,
            reportedAreaHa: null,
            featureAreaHa: 100,
            overlapAreaHa: 50,
            overlapPct: 42,
            attributes: { numero_emb: '0123', nome_uc: 'Parque' },
          },
        },
      ],
    });
    expect(response.body).not.toMatch(/cpf_cnpj|autuado|Pessoa privada/u);
  });

  it.each<unknown[]>([
    [''],
    ['?limit=1'],
    ['?areaId=not-a-uuid'],
    [`?bbox=${bbox}&limit=301`],
    [`?bbox=${bbox}&extra=1`],
    [`?bbox=${bbox}&bbox=${bbox}`],
    [`?bbox=${bbox}%00`],
  ])('returns 400 for invalid query %s', async (suffix) => {
    const response = await app.inject({
      method: 'GET',
      url: path + String(suffix),
    });
    expect(response.statusCode).toBe(400);
    expect(query).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown layer and a missing AOI', async () => {
    const unknown = await app.inject({
      method: 'GET',
      url: `/layers/unknown/features?bbox=${bbox}`,
    });
    expect(unknown.statusCode).toBe(404);
    expect(query).not.toHaveBeenCalled();
    query.mockResolvedValueOnce({ rows: [] });
    const missingAoi = await app.inject({
      method: 'GET',
      url: `${path}?areaId=${areaId}`,
    });
    expect(missingAoi.statusCode).toBe(404);
    expect(missingAoi.json()).toMatchObject({
      message: 'Area of interest not found',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('serves empty GeoJSON without a bbox outside the coverage envelope', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `${path}?bbox=0,0,1,1`,
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe(
      'application/geo+json; charset=utf-8',
    );
    expect(response.json()).not.toHaveProperty('bbox');
    expect(response.json()).toMatchObject({
      features: [],
      metadata: {
        sourceStatus: 'outside_coverage',
        coverageStatus: 'outside_coverage',
        count: 0,
      },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns structured JSON for WFS unavailability', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('<ows:ExceptionReport />', {
        headers: { 'Content-Type': 'application/xml' },
      }),
    );
    const response = await app.inject({
      method: 'GET',
      url: `${path}?bbox=${bbox}`,
    });
    expect(response.statusCode).toBe(503);
    expect(response.headers['content-type']).toBe(
      'application/json; charset=utf-8',
    );
    expect(response.json()).toEqual({
      statusCode: 503,
      error: 'Service Unavailable',
      code: 'UPSTREAM_SOURCE_UNAVAILABLE',
      layerId: 'icmbio_embargos',
      sourceStatus: 'unavailable',
      message:
        'Fonte oficial temporariamente indisponível. Não é possível confirmar ausência de ocorrências.',
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('masks database failures at the API boundary', async () => {
    query.mockRejectedValueOnce(new Error('private database details'));
    const response = await app.inject({
      method: 'GET',
      url: `${path}?areaId=${areaId}`,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      statusCode: 503,
      message: 'Database service temporarily unavailable',
    });
    expect(response.body).not.toContain('private database details');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
