import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';

const row = {
  ibge_code: '1100205',
  name: 'Porto Velho',
  state_abbr: 'RO',
  source_year: 2025,
  area_km2: 34090.95,
  centroid: [-63.9039, -8.7612],
  bbox: [-66.809, -9.985, -62.583, -7.969],
  geometry: {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [-64.0, -9.0],
          [-63.5, -9.0],
          [-63.5, -8.5],
          [-64.0, -8.5],
          [-64.0, -9.0],
        ],
      ],
    ],
  },
};

const feature = {
  type: 'Feature',
  id: '1100205',
  bbox: row.bbox,
  geometry: row.geometry,
  properties: {
    ibgeCode: '1100205',
    name: 'Porto Velho',
    stateAbbr: 'RO',
    sourceYear: 2025,
    areaKm2: 34090.95,
    centroid: row.centroid,
  },
};

describe('Municipalities API (e2e)', () => {
  let app: NestFastifyApplication;
  const query = vi.fn();

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DatabaseService)
      .useValue({ query, checkPostgis: vi.fn() })
      .compile();

    app = moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  beforeEach(() => {
    query.mockReset();
  });

  it('returns a GeoJSON collection with the resolved source year', async () => {
    query.mockResolvedValueOnce({ rows: [row] });
    const response = await app.inject({
      method: 'GET',
      url: '/municipalities?state=ro',
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe(
      'application/geo+json; charset=utf-8',
    );
    expect(response.json()).toEqual({
      type: 'FeatureCollection',
      bbox: row.bbox,
      metadata: {
        crs: 'EPSG:4326',
        count: 1,
        sourceYear: 2025,
        filters: {
          state: 'RO',
          year: null,
          q: null,
          bbox: null,
          point: null,
          simplify: 0,
        },
      },
      features: [feature],
    });
  });

  it('passes bbox and point filters through to PostGIS and returns them in metadata', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    const response = await app.inject({
      method: 'GET',
      url: '/municipalities?bbox=-70,-15,-60,-5&lng=-64&lat=-8&year=2025&simplify=.01',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      type: 'FeatureCollection',
      metadata: {
        crs: 'EPSG:4326',
        count: 0,
        sourceYear: 2025,
        filters: {
          state: null,
          year: 2025,
          q: null,
          bbox: [-70, -15, -60, -5],
          point: [-64, -8],
          simplify: 0.01,
        },
      },
      features: [],
    });
    expect(query).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('ST_Intersects(m.geom,'),
      [0.01, 2025, -70, -15, -60, -5, -64, -8],
    );
    expect(query.mock.lastCall?.[0]).toContain('ST_Covers(m.geom,');
  });

  it.each([
    'state=R',
    'state=RO&state=SP',
    'year=2025.0',
    'q=%20',
    'q=Porto%00Velho',
    'bbox=2,3,1,4',
    'lng=-64',
    'lng=-64&lat=91',
    'simplify=.2',
  ])('returns 400 for invalid collection query %s', async (search) => {
    const response = await app.inject({
      method: 'GET',
      url: `/municipalities?${search}`,
    });
    expect(response.statusCode).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it('returns a single GeoJSON feature by IBGE code', async () => {
    query.mockResolvedValueOnce({ rows: [row] });
    const response = await app.inject({
      method: 'GET',
      url: '/municipalities/1100205?year=2025&simplify=.01',
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe(
      'application/geo+json; charset=utf-8',
    );
    expect(response.json()).toEqual(feature);
    expect(query).toHaveBeenCalledExactlyOnceWith(expect.any(String), [
      0.01,
      '1100205',
      2025,
    ]);
  });

  it.each(['11002xy', '1100205?year=1899', '1100205?simplify=-1'])(
    'returns 400 for invalid detail request %s',
    async (path) => {
      const response = await app.inject({
        method: 'GET',
        url: `/municipalities/${path}`,
      });
      expect(response.statusCode).toBe(400);
      expect(query).not.toHaveBeenCalled();
    },
  );

  it('returns 404 when the requested municipality is missing', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    const response = await app.inject({
      method: 'GET',
      url: '/municipalities/9999999',
    });
    expect(response.statusCode).toBe(404);
  });

  it.each(['/municipalities', '/municipalities/1100205'])(
    'returns 503 on database failure at %s',
    async (url) => {
      query.mockRejectedValueOnce(new Error('connection refused'));
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({
        message: 'Municipalities database query failed',
      });
    },
  );

  afterAll(async () => {
    await app?.close();
  });
});
