import {
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DatabaseService } from '../database/database.service.js';
import {
  parseEditionQuery,
  parseMunicipalitiesQuery,
} from './municipalities.query.js';
import { MunicipalitiesService } from './municipalities.service.js';

const portoVelho = {
  ibge_code: '1100205',
  name: 'Porto Velho',
  state_abbr: 'RO',
  source_year: 2025,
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
  bbox: [-66.809, -9.985, -62.583, -7.969],
  area_km2: 34090.95,
  centroid: [-63.9039, -8.7612],
};

const portoVelhoFeature = {
  type: 'Feature',
  id: '1100205',
  bbox: portoVelho.bbox,
  geometry: portoVelho.geometry,
  properties: {
    ibgeCode: '1100205',
    name: 'Porto Velho',
    stateAbbr: 'RO',
    sourceYear: 2025,
    areaKm2: 34090.95,
    centroid: portoVelho.centroid,
  },
};

describe('MunicipalitiesService', () => {
  const query = vi.fn();
  let service: MunicipalitiesService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        MunicipalitiesService,
        { provide: DatabaseService, useValue: { query } },
      ],
    }).compile();
    service = module.get(MunicipalitiesService);
  });

  beforeEach(() => {
    query.mockReset();
  });

  it('binds all user input and transforms the spatial filters to the stored SRID', async () => {
    const search = String.raw`%'_\Porto`;
    query.mockResolvedValueOnce({ rows: [] });
    await service.findAll(
      parseMunicipalitiesQuery({
        state: 'ro',
        year: '2025',
        q: search,
        bbox: '-70,-15,-60,-5',
        lng: '-64',
        lat: '-8',
        simplify: '0.01',
      }),
    );

    expect(query).toHaveBeenCalledExactlyOnceWith(expect.any(String), [
      0.01,
      'RO',
      2025,
      String.raw`%\%'\_\\Porto%`,
      search,
      -70,
      -15,
      -60,
      -5,
      -64,
      -8,
    ]);
    const sql = query.mock.lastCall?.[0] as string;
    expect(sql).not.toContain(search);
    expect(sql).toContain('m.state_abbr = $2');
    expect(sql).toContain('m.source_year = $3');
    expect(sql).not.toContain('MAX(edition.source_year)');
    expect(sql).toContain(
      String.raw`(m.name ILIKE $4 ESCAPE E'\\' OR m.ibge_code = $5)`,
    );
    expect(sql).toContain(
      'ST_Intersects(m.geom, ST_Transform(ST_MakeEnvelope($6, $7, $8, $9, 4326), 4674))',
    );
    expect(sql).toContain(
      'ST_Covers(m.geom, ST_Transform(ST_SetSRID(ST_MakePoint($10, $11), 4326), 4674))',
    );
  });

  it('selects the latest year for the state and assembles the collection and its bbox', async () => {
    const ariquemes = {
      ...portoVelho,
      ibge_code: '1100023',
      name: 'Ariquemes',
      bbox: [-64, -11, -60, -9],
    };
    query.mockResolvedValueOnce({ rows: [ariquemes, portoVelho] });
    const filters = parseMunicipalitiesQuery({ state: 'ro', q: 'o' });
    const response = await service.findAll(filters);

    expect(query).toHaveBeenCalledExactlyOnceWith(expect.any(String), [
      0,
      'RO',
      '%o%',
      'o',
    ]);
    const sql = query.mock.lastCall?.[0] as string;
    expect(sql).toContain(
      'MAX(edition.source_year) FROM geo.municipalities AS edition WHERE edition.state_abbr = $2',
    );
    expect(sql).toContain('municipalities_4326 AS MATERIALIZED');
    expect(sql).toContain('prepared_geometries AS MATERIALIZED');
    expect(sql).toContain('feature_geometries AS MATERIALIZED');
    expect(sql).toContain('ST_Transform(m.geom, 4326) AS geom_4326');
    expect(sql).toContain(
      'ST_Multi(ST_SimplifyPreserveTopology(geom_4326, $1))',
    );
    expect(sql).toContain('ELSE geom_4326');
    expect(sql).toContain('ST_ReducePrecision(base_output_geom, 1e-6)');
    expect(sql).toContain('ST_ForcePolygonCCW');
    expect(sql).toContain('ST_AsGeoJSON(output_geom, 6)::json');
    expect(sql).toContain('ST_Area(geom_4326::geography)');
    expect(sql).toContain('ST_XMin(output_geom)');
    expect(sql).toContain('ST_PointOnSurface(geom_4326)');
    expect(sql).toContain('TRIM(m.state_abbr)');
    expect(sql).toContain('ORDER BY m.name ASC, m.ibge_code ASC');
    expect(response).toEqual({
      type: 'FeatureCollection',
      bbox: [-66.809, -11, -60, -7.969],
      metadata: { crs: 'EPSG:4326', count: 2, sourceYear: 2025, filters },
      features: [
        {
          ...portoVelhoFeature,
          id: '1100023',
          bbox: [-64, -11, -60, -9],
          properties: {
            ...portoVelhoFeature.properties,
            ibgeCode: '1100023',
            name: 'Ariquemes',
          },
        },
        portoVelhoFeature,
      ],
    });
  });

  it.each([{}, { year: '2024' }])(
    'omits the bbox for empty results with query %j',
    async (input) => {
      query.mockResolvedValueOnce({ rows: [] });
      const filters = parseMunicipalitiesQuery(input);
      const collection = await service.findAll(filters);
      expect(collection).not.toHaveProperty('bbox');
      expect(collection).toEqual({
        type: 'FeatureCollection',
        metadata: {
          crs: 'EPSG:4326',
          count: 0,
          sourceYear: filters.year,
          filters,
        },
        features: [],
      });
    },
  );

  it('uses the latest year per state when state and year are omitted', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await service.findAll(parseMunicipalitiesQuery({}));
    expect(query).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(
        'm.source_year = (SELECT MAX(edition.source_year) FROM geo.municipalities AS edition WHERE edition.state_abbr = m.state_abbr)',
      ),
      [0],
    );
  });

  it('sets metadata.sourceYear to null when returned features span multiple editions', async () => {
    query.mockResolvedValueOnce({
      rows: [
        { ...portoVelho, source_year: 2024 },
        { ...portoVelho, ibge_code: '1200401', state_abbr: 'AC', source_year: 2025 },
      ],
    });
    const response = await service.findAll(parseMunicipalitiesQuery({}));
    expect(response.metadata.sourceYear).toBeNull();
  });

  it('returns a feature and scopes the default edition to the requested code', async () => {
    query.mockResolvedValueOnce({ rows: [portoVelho] });
    await expect(
      service.findByIbgeCode('1100205', parseEditionQuery({})),
    ).resolves.toEqual(portoVelhoFeature);
    expect(query).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('WHERE edition.ibge_code = $2'),
      [0, '1100205', null],
    );
  });

  it('throws 404 when no feature matches the requested code and year', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await expect(
      service.findByIbgeCode(
        '1100205',
        parseEditionQuery({ year: '2024', simplify: '.1' }),
      ),
    ).rejects.toThrow(NotFoundException);
    expect(query).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('COALESCE($3::smallint'),
      [0.1, '1100205', 2024],
    );
  });

  it('logs a warning and throws 503 when either request hits a database error', async () => {
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    try {
      query.mockRejectedValue(new Error('connection refused'));
      await expect(
        service.findAll(parseMunicipalitiesQuery({})),
      ).rejects.toThrow(ServiceUnavailableException);
      await expect(
        service.findByIbgeCode('1100205', parseEditionQuery({})),
      ).rejects.toThrow(ServiceUnavailableException);
      expect(warn).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenCalledWith('Municipalities database query failed');
    } finally {
      warn.mockRestore();
    }
  });
});
