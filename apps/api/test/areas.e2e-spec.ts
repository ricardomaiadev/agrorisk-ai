import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';

const id = 'b436f451-8b59-438b-8a67-5d3257fffeb5';
const path = `/areas/${id}`;
const ring = [
  [-64, -9],
  [-63, -9],
  [-63, -8],
  [-64, -9],
];
const polygon = { type: 'Polygon', coordinates: [ring] };
const row = {
  id,
  name: 'Fazenda',
  origin: 'drawn',
  car_code: null,
  source_name: null,
  notes: null,
  geometry: { type: 'MultiPolygon', coordinates: [[ring]] },
  bbox: [-64, -9, -63, -8],
  centroid: [-63.25, -8.5],
  area_ha: 100,
  area_km2: 1,
  municipalities: [],
  coverage_percentage: 0,
  covered_area_ha: 0,
  imported_states: ['RO'],
  created_at: new Date('2026-12-23T10:00:00Z'),
  updated_at: new Date('2026-12-23T10:00:00Z'),
};
const body = { name: row.name, origin: row.origin, geometry: polygon };
const geoJson = 'application/geo+json; charset=utf-8';

describe('Areas API (e2e)', () => {
  let app: NestFastifyApplication;
  const query = vi.fn();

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

  beforeEach(() => query.mockReset());

  afterAll(async () => {
    await app?.close();
  });

  it('GET /areas returns a filtered GeoJSON collection', async () => {
    query.mockResolvedValueOnce({ rows: [row] });
    const response = await app.inject({
      method: 'GET',
      url: '/areas?origin=drawn&q=Fazenda&bbox=-65,-10,-62,-7',
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe(geoJson);
    expect(response.json()).toMatchObject({
      type: 'FeatureCollection',
      bbox: row.bbox,
      metadata: {
        crs: 'EPSG:4326',
        count: 1,
        filters: { origin: 'drawn', q: 'Fazenda', bbox: [-65, -10, -62, -7] },
      },
      features: [{ id, geometry: row.geometry }],
    });
    expect(query).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('ST_Intersects(a.geom,'),
      ['drawn', '%Fazenda%', -65, -10, -62, -7],
    );
  });

  it('GET /areas/:id returns a GeoJSON feature', async () => {
    query.mockResolvedValueOnce({ rows: [row] });
    const response = await app.inject({ method: 'GET', url: path });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe(geoJson);
    expect(response.json()).toMatchObject({
      type: 'Feature',
      id,
      bbox: row.bbox,
      properties: {
        id,
        name: row.name,
        coverage: { status: 'outside_coverage' },
      },
    });
  });

  it('POST /areas/preview returns computed properties without an ID', async () => {
    query.mockResolvedValueOnce({ rows: [row] });
    const response = await app.inject({
      method: 'POST',
      url: '/areas/preview',
      payload: { geometry: polygon },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe(geoJson);
    expect(response.json()).toMatchObject({
      type: 'Feature',
      geometry: row.geometry,
      properties: { centroid: row.centroid, areaHa: 100 },
    });
    expect(response.json()).not.toHaveProperty('id');
  });

  it('POST /areas returns the created GeoJSON feature', async () => {
    query.mockResolvedValueOnce({ rows: [row] });
    const response = await app.inject({
      method: 'POST',
      url: '/areas',
      payload: body,
    });
    expect(response.statusCode).toBe(201);
    expect(response.headers['content-type']).toBe(geoJson);
    expect(response.json()).toMatchObject({
      id,
      properties: { name: row.name, createdAt: '2026-12-23T10:00:00.000Z' },
    });
  });

  it('PATCH /areas/:id returns the updated GeoJSON feature', async () => {
    query
      .mockResolvedValueOnce({ rows: [row] })
      .mockResolvedValueOnce({ rows: [{ ...row, name: 'Sítio' }] });
    const response = await app.inject({
      method: 'PATCH',
      url: path,
      payload: { name: ' Sítio ' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe(geoJson);
    expect(response.json()).toMatchObject({
      id,
      properties: { name: 'Sítio' },
    });
    expect(query).toHaveBeenLastCalledWith(
      expect.stringContaining('UPDATE geo.areas_of_interest'),
      [id, 'Sítio'],
    );
  });

  it('DELETE /areas/:id responds with 204 and an empty body', async () => {
    query.mockResolvedValueOnce({ rows: [{ id }] });
    const response = await app.inject({ method: 'DELETE', url: path });
    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
  });

  it.each([
    { method: 'GET', url: '/areas?q=a%00b' },
    { method: 'GET', url: '/areas?origin=drawn&origin=imported' },
    { method: 'GET', url: '/areas/not-a-uuid' },
    { method: 'POST', url: '/areas/preview', payload: {} },
    {
      method: 'POST',
      url: '/areas',
      payload: { ...body, origin: 'car_official' },
    },
    { method: 'PATCH', url: path, payload: {} },
    { method: 'DELETE', url: '/areas/not-a-uuid' },
  ] as const)('returns 400 for invalid request %j', async (request) => {
    const response = await app.inject(request);
    expect(response.statusCode).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  it('returns 400 when PostGIS rejects a structurally valid preview geometry', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    const response = await app.inject({
      method: 'POST',
      url: '/areas/preview',
      payload: { geometry: polygon },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      message: expect.stringContaining('positive area'),
    });
  });

  it.each(['GET', 'PATCH', 'DELETE'] as const)(
    'returns 404 for %s on a missing area',
    async (method) => {
      query.mockResolvedValueOnce({ rows: [] });
      const response = await app.inject({
        method,
        url: path,
        ...(method === 'PATCH' && { payload: { notes: null } }),
      });
      expect(response.statusCode).toBe(404);
    },
  );

  it.each(['POST', 'PATCH'] as const)(
    'returns 409 for duplicate CAR code via %s',
    async (method) => {
      const carCode = 'RO-1100205-ABCD1234EFGH5678';
      const sourceName = 'SICAR / consulta.car.gov.br';
      if (method === 'PATCH') {
        query.mockResolvedValueOnce({
          rows: [
            {
              origin: 'car_official',
              car_code: carCode,
              source_name: sourceName,
            },
          ],
        });
      }
      query.mockRejectedValueOnce({ code: '23505' });
      const response = await app.inject({
        method,
        url: method === 'POST' ? '/areas' : path,
        payload:
          method === 'POST'
            ? { ...body, origin: 'car_official', carCode, sourceName }
            : { carCode },
      });
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({
        message: 'A property with this CAR code already exists',
      });
    },
  );

  it('returns a generic 503 on DB failure', async () => {
    query.mockRejectedValueOnce(new Error('connection refused'));
    const response = await app.inject({ method: 'GET', url: '/areas' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      message: 'Areas database query failed',
    });
  });
});
