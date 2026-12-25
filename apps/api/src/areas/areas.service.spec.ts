import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DatabaseService } from '../database/database.service.js';
import { AreasService } from './areas.service.js';
import { parseAreaGeometry, parseAreasQuery } from './areas.validation.js';

const id = 'b436f451-8b59-438b-8a67-5d3257fffeb5';
const geometry = parseAreaGeometry({
  type: 'Polygon',
  coordinates: [
    [
      [-64, -9],
      [-63, -9],
      [-63, -8],
      [-64, -9],
    ],
  ],
});
const municipality = {
  ibgeCode: '1100205',
  name: 'Porto Velho',
  stateAbbr: 'RO',
  sourceYear: 2025,
  intersectionAreaHa: 100,
  percentageOfArea: 100,
};
const row = {
  id,
  name: 'Sítio',
  origin: 'drawn',
  car_code: null,
  source_name: null,
  notes: null,
  created_at: new Date('2026-12-23T10:00:00Z'),
  updated_at: new Date('2026-12-23T10:00:00Z'),
  geometry,
  bbox: [-64, -9, -63, -8],
  centroid: [-63.25, -8.5],
  area_ha: 100,
  area_km2: 1,
  municipalities: [municipality],
  coverage_percentage: 100,
  covered_area_ha: 100,
  imported_states: ['AC', 'RO'],
};
const validCarCode = 'RO-1100205-ABCD1234EFGH5678';
const officialSource = 'SICAR / consulta.car.gov.br';
const payload = {
  name: row.name,
  origin: 'car_official' as const,
  carCode: validCarCode,
  notes: null,
  sourceName: officialSource,
  geometry,
};
const duplicateCarCode = Object.assign(new Error('unique violation'), {
  code: '23505',
});

describe('AreasService', () => {
  const query = vi.fn();
  let service: AreasService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        AreasService,
        { provide: DatabaseService, useValue: { query } },
      ],
    }).compile();
    service = module.get(AreasService);
  });

  beforeEach(() => query.mockReset());

  it('binds filters and escapes ILIKE wildcards, preserving the GiST operand', async () => {
    const filters = parseAreasQuery({
      origin: 'drawn',
      q: "X%_\\'Y",
      bbox: '-70,-15,-60,-5',
    });
    query.mockResolvedValueOnce({
      rows: [row, { ...row, bbox: [-65, -10, -64, -9] }],
    });
    const result = await service.findAll(filters);
    expect(result).toMatchObject({
      type: 'FeatureCollection',
      bbox: [-65, -10, -63, -8],
      metadata: { crs: 'EPSG:4326', count: 2, filters },
    });
    expect(query).toHaveBeenCalledExactlyOnceWith(expect.any(String), [
      'drawn',
      "%X\\%\\_\\\\'Y%",
      -70,
      -15,
      -60,
      -5,
    ]);
    const sql = query.mock.lastCall?.[0];
    expect(sql).toContain(String.raw`a.name ILIKE $2 ESCAPE E'\\'`);
    expect(sql).toContain(
      'ST_Intersects(a.geom, ST_Transform(ST_MakeEnvelope($3, $4, $5, $6, 4326), 4674))',
    );
    expect(sql).toContain('ORDER BY a.created_at DESC, a.id ASC');
    expect(sql).not.toContain(filters.q);
  });

  it('omits bbox from an empty collection', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    const filters = parseAreasQuery({});
    expect(await service.findAll(filters)).toEqual({
      type: 'FeatureCollection',
      metadata: { crs: 'EPSG:4326', count: 0, filters },
      features: [],
    });
  });

  it.each([
    [
      100,
      [municipality],
      ['AC', 'RO'],
      'full' as const,
      'Área integralmente coberta pela malha territorial importada (AC, RO).',
    ],
    [
      99.6,
      [municipality],
      ['AC', 'RO'],
      'partial' as const,
      'Área parcialmente fora da cobertura territorial dos dados importados (99.6% coberto; UFs disponíveis: AC, RO). Ausência de dados não implica ausência de ocorrências.',
    ],
    [
      0,
      [municipality],
      ['RO'],
      'partial' as const,
      'Área parcialmente fora da cobertura territorial dos dados importados (0% coberto; UFs disponíveis: RO). Ausência de dados não implica ausência de ocorrências.',
    ],
    [
      0,
      [],
      [],
      'outside_coverage' as const,
      'Área fora da cobertura territorial dos dados importados (UFs disponíveis: nenhuma). Ausência de dados não implica ausência de ocorrências.',
    ],
    [
      0.01,
      [],
      ['RO'],
      'outside_coverage' as const,
      'Área fora da cobertura territorial dos dados importados (UFs disponíveis: RO). Ausência de dados não implica ausência de ocorrências.',
    ],
  ])(
    'maps %s percent and topological coverage_status %s',
    async (
      coveragePercentage,
      municipalities,
      importedStates,
      status,
      message,
    ) => {
      query.mockResolvedValueOnce({
        rows: [
          {
            ...row,
            coverage_percentage: coveragePercentage,
            covered_area_ha: coveragePercentage,
            coverage_status: status,
            municipalities,
            imported_states: importedStates,
          },
        ],
      });
      const result = await service.preview(geometry);
      expect(result).not.toHaveProperty('id');
      expect(result.properties).toMatchObject({
        municipalities,
        coverage: {
          coveragePercentage,
          coveredAreaHa: coveragePercentage,
          importedStates,
          status,
          message,
        },
      });
      expect(query).toHaveBeenCalledExactlyOnceWith(expect.any(String), [
        JSON.stringify(geometry),
      ]);
      const sql = query.mock.lastCall?.[0];
      expect(sql).toContain('ST_IsValid(geom_4674)');
      expect(sql).toContain('ST_Intersects(m.geom, a.geom_4674)');
      expect(sql).toContain('latest_municipalities AS MATERIALIZED');
      expect(sql).toContain('ST_Union(clipped_geom)');
      expect(sql).toContain('ST_Difference(a.geom_4674, union_geom)');
      expect(sql).toContain('CASE WHEN used_reduced THEN 6 ELSE 9 END');
      expect(sql).not.toMatch(/INSERT INTO|UPDATE geo|DELETE FROM/);
    },
  );

  it('reports an invalid PostGIS geometry in preview and create', async () => {
    query.mockResolvedValue({ rows: [] });
    await expect(service.preview(geometry)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.create(payload)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('inserts only validated geometry and binds all persistence fields', async () => {
    query.mockResolvedValueOnce({
      rows: [
        {
          ...row,
          origin: 'car_official',
          car_code: payload.carCode,
          source_name: payload.sourceName,
        },
      ],
    });
    expect(await service.create(payload)).toMatchObject({
      id,
      properties: {
        id,
        origin: 'car_official',
        carCode: payload.carCode,
        sourceName: payload.sourceName,
        createdAt: '2026-12-23T10:00:00.000Z',
      },
    });
    expect(query).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(
        'SELECT $2, $3, $4, $5, $6, geom_4674 FROM validated_geometry',
      ),
      [
        JSON.stringify(geometry),
        payload.name,
        'car_official',
        validCarCode,
        officialSource,
        null,
      ],
    );
  });

  it('returns 409 for duplicate CAR codes on create and update', async () => {
    query.mockRejectedValueOnce(duplicateCarCode);
    await expect(service.create(payload)).rejects.toThrow(ConflictException);
    query
      .mockResolvedValueOnce({
        rows: [
          {
            origin: 'car_official',
            car_code: validCarCode,
            source_name: officialSource,
          },
        ],
      })
      .mockRejectedValueOnce(duplicateCarCode);
    await expect(
      service.update(id, { carCode: validCarCode }),
    ).rejects.toThrow('A property with this CAR code already exists');
  });

  it.each([
    ['drawn', { origin: 'car_official' as const }],
    ['car_official', { carCode: null }],
    ['car_official', { sourceName: null }],
    ['drawn', { carCode: validCarCode }],
  ])(
    'validates CAR fields against an existing %s row',
    async (origin, patch) => {
      query.mockResolvedValueOnce({
        rows: [
          {
            origin,
            car_code: origin === 'drawn' ? null : validCarCode,
            source_name: origin === 'drawn' ? null : officialSource,
          },
        ],
      });
      await expect(service.update(id, patch)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(query).toHaveBeenCalledTimes(1);
    },
  );

  it('uses the CAR constraint to reject a concurrent change that invalidates the patch', async () => {
    query.mockResolvedValueOnce({ rows: [row] }).mockRejectedValueOnce({
      code: '23514',
      constraint: 'areas_of_interest_car_code_check',
    });
    await expect(service.update(id, { carCode: null })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('validates new geometry before updating and keeps untouched fields out of SET', async () => {
    query
      .mockResolvedValueOnce({
        rows: [
          {
            origin: 'car_official',
            car_code: validCarCode,
            source_name: officialSource,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ valid: true }] })
      .mockResolvedValueOnce({ rows: [{ ...row, origin: 'imported' }] });
    await expect(
      service.update(id, { origin: 'imported', carCode: null, geometry }),
    ).resolves.toMatchObject({
      properties: { origin: 'imported', carCode: null },
    });
    expect(query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('SELECT EXISTS'),
      [JSON.stringify(geometry)],
    );
    expect(query).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining(
        'SET updated_at = now(), origin = $2, car_code = $3, geom = ST_Multi(',
      ),
      [id, 'imported', null, JSON.stringify(geometry)],
    );
    expect(query.mock.lastCall?.[0]).not.toContain('name =');
  });

  it('rejects an invalid geometry patch before mutation', async () => {
    query
      .mockResolvedValueOnce({ rows: [row] })
      .mockResolvedValueOnce({ rows: [{ valid: false }] });
    await expect(service.update(id, { geometry })).rejects.toThrow(
      BadRequestException,
    );
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('returns 404 for reads, updates, and deletes of missing rows', async () => {
    query.mockResolvedValue({ rows: [] });
    await expect(service.findById(id)).rejects.toThrow(NotFoundException);
    await expect(service.update(id, { notes: null })).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.remove(id)).rejects.toThrow(NotFoundException);
  });

  it('returns a generic 503 for other database failures', async () => {
    query.mockRejectedValueOnce(new Error('private database error'));
    await expect(service.findById(id)).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
