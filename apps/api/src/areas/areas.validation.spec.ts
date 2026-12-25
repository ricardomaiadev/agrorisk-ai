import { BadRequestException } from '@nestjs/common';
import {
  parseAreaGeometry,
  parseAreaId,
  parseAreasQuery,
  parseCreateAreaBody,
  parsePreviewAreaBody,
  parseUpdateAreaBody,
} from './areas.validation.js';

const ring = [
  [-64, -9],
  [-63, -9],
  [-63, -8],
  [-64, -9],
];
const polygon = { type: 'Polygon', coordinates: [ring] };
const normalized = { type: 'MultiPolygon', coordinates: [[ring]] };
const payload = { name: ' Fazenda ', origin: 'drawn', geometry: polygon };

describe('area request validation', () => {
  it('accepts UUIDs regardless of case', () => {
    const id = 'B436F451-8B59-438B-8A67-5D3257FFFEB5';
    expect(parseAreaId(id)).toBe(id);
  });

  it.each(['', 'bad-id', 'b436f451-8b59-438b-8a67-5d3257fffeb5\0'])(
    'rejects invalid IDs (%j)',
    (id) => expect(() => parseAreaId(id)).toThrow(BadRequestException),
  );

  it('parses absent filters and accepts coordinate bounds', () => {
    expect(parseAreasQuery({})).toEqual({ origin: null, q: null, bbox: null });
    expect(
      parseAreasQuery({
        origin: 'imported',
        q: ' Sítio ',
        bbox: '-180,-90,180,90',
      }),
    ).toEqual({ origin: 'imported', q: 'Sítio', bbox: [-180, -90, 180, 90] });
  });

  it.each([
    { origin: 'unknown' },
    { origin: ' drawn' },
    { origin: 'drawn\0' },
    { origin: ['drawn'] },
    { q: 12 },
    { q: ['x'] },
    { q: null },
    { q: ' ' },
    { q: 'ab\0c' },
    { q: 'x'.repeat(101) },
    { bbox: [0, 0, 3, 4] },
    { bbox: '0,0,3' },
    { bbox: '0,0,3,4,5' },
    { bbox: ',0,3,4' },
    { bbox: '0,0,3,4\0' },
    { bbox: 'NaN,0,3,4' },
    { bbox: '0,0,1e999,4' },
    { bbox: '-181,0,3,4' },
    { bbox: '0,-91,3,4' },
    { bbox: '0,0,181,4' },
    { bbox: '0,0,3,91' },
    { bbox: '3,0,3,4' },
    { bbox: '0,5,3,4' },
  ])('rejects invalid query %j', (query) => {
    expect(() => parseAreasQuery(query)).toThrow(BadRequestException);
  });

  it('normalizes a Polygon and drops dimensions and foreign members', () => {
    const input = {
      ...polygon,
      foreign: true,
      coordinates: [ring.map((p, i) => [...p, i])],
    };
    expect(parseAreaGeometry(input)).toEqual(normalized);
  });

  it('keeps every polygon and interior ring in MultiPolygon input', () => {
    const small = [
      [-63.9, -8.99],
      [-63.8, -8.98],
      [-63.8, -8.99],
      [-63.9, -8.99],
    ];
    const separate = ring.map(([lng, lat]) => [lng + 2, lat]);
    const geometry = {
      type: 'MultiPolygon',
      coordinates: [[ring, small], [separate]],
    };
    expect(parseAreaGeometry(geometry)).toEqual(geometry);
    expect(parsePreviewAreaBody({ geometry })).toEqual({ geometry });
  });

  it.each<unknown[]>([
    [null],
    [[]],
    [{}],
    [{ type: 'Point', coordinates: [0, 0] }],
    [{ ...polygon, type: 'Polygon\0' }],
    [{ ...polygon, coordinates: [] }],
    [{ ...normalized, coordinates: [] }],
    [{ ...normalized, coordinates: [[]] }],
    [{ ...polygon, coordinates: [[]] }],
    [{ ...polygon, coordinates: [ring.slice(0, 3)] }],
    [{ ...polygon, coordinates: [[...ring.slice(0, 3), [-64, -8]]] }],
    ...(
      [
        [181, 0],
        [-181, 0],
        [0, 91],
        [0, -91],
        [0],
        ['0', 0],
        ['0\0', 0],
        [NaN, 0],
        [0, Infinity],
        0,
      ] as unknown[]
    ).map((position): unknown[] => [
      { ...polygon, coordinates: [[ring[0], position, ...ring.slice(2)]] },
    ]),
  ])('rejects invalid geometry %j', (geometry) => {
    expect(() => parseAreaGeometry(geometry)).toThrow(BadRequestException);
  });

  it('rejects geometries exceeding complexity limits', () => {
    const oversizedRing = [
      ...Array.from({ length: 10_000 }, (_, i) => [
        -64 + (i % 100) * 0.001,
        -9 + Math.floor(i / 100) * 0.001,
      ]),
      [-64, -9],
    ];
    expect(() =>
      parseAreaGeometry({ type: 'Polygon', coordinates: [oversizedRing] }),
    ).toThrow(BadRequestException);

    const tooManyPolygons = Array.from({ length: 101 }, () => [ring]);
    expect(() =>
      parseAreaGeometry({
        type: 'MultiPolygon',
        coordinates: tooManyPolygons,
      }),
    ).toThrow(BadRequestException);
  });

  it.each([null, [], {}])('requires a geometry in preview body %j', (body) => {
    expect(() => parsePreviewAreaBody(body)).toThrow(BadRequestException);
  });

  it('trims create fields and normalizes omitted and blank optional values', () => {
    expect(
      parseCreateAreaBody({
        ...payload,
        sourceName: ' IBGE ',
        carCode: ' ',
        notes: null,
      }),
    ).toEqual({
      name: 'Fazenda',
      origin: 'drawn',
      carCode: null,
      sourceName: 'IBGE',
      notes: null,
      geometry: normalized,
    });
    expect(
      parseCreateAreaBody({
        ...payload,
        origin: 'car_official',
        carCode: ' ro-1100205-abcd1234 ',
        sourceName: ' SICAR / consulta.car.gov.br ',
        notes: ' A ',
      }),
    ).toMatchObject({
      carCode: 'RO-1100205-ABCD1234',
      sourceName: 'SICAR / consulta.car.gov.br',
      notes: 'A',
    });
  });

  it('accepts field lengths at their limits', () => {
    expect(
      parseCreateAreaBody({
        ...payload,
        name: 'á'.repeat(120),
        origin: 'car_official',
        carCode: `RO-1100205-${'A'.repeat(64)}`,
        sourceName: 'x'.repeat(160),
        notes: 'x'.repeat(2000),
      }).name,
    ).toHaveLength(120);
    expect(parseAreasQuery({ q: 'x'.repeat(100) }).q).toHaveLength(100);
  });

  it.each([undefined, null, '  '])(
    'requires CAR code for official entries (%j)',
    (carCode) => {
      expect(() =>
        parseCreateAreaBody({
          ...payload,
          origin: 'car_official',
          carCode,
          sourceName: 'SICAR',
        }),
      ).toThrow('carCode is required for car_official areas');
    },
  );

  it('enforces canonical CAR code, official sourceName, and blocks CAR code on non-official areas', () => {
    expect(() =>
      parseCreateAreaBody({
        ...payload,
        origin: 'car_official',
        carCode: 'RO-123',
        sourceName: 'SICAR',
      }),
    ).toThrow('canonical format');
    expect(() =>
      parseCreateAreaBody({
        ...payload,
        origin: 'car_official',
        carCode: 'RO-1100205-ABCD1234',
      }),
    ).toThrow('sourceName is required for car_official areas');
    expect(() =>
      parseCreateAreaBody({
        ...payload,
        origin: 'drawn',
        carCode: 'RO-1100205-ABCD1234',
      }),
    ).toThrow('carCode is only allowed for car_official areas');
  });

  it.each([
    { name: '' },
    { name: null },
    { name: 'x'.repeat(121) },
    { name: 'a\0b' },
    { origin: 1 },
    { origin: 'imported\0' },
    { carCode: [] },
    { carCode: 'x'.repeat(81) },
    { carCode: 'a\0b' },
    { sourceName: false },
    { sourceName: 'x'.repeat(161) },
    { sourceName: 'a\0b' },
    { notes: {} },
    { notes: 'x'.repeat(2001) },
    { notes: 'a\0b' },
    { geometry: null },
  ])('validates fields for both create and patch (%j)', (fields) => {
    expect(() => parseCreateAreaBody({ ...payload, ...fields })).toThrow(
      BadRequestException,
    );
    expect(() => parseUpdateAreaBody(fields)).toThrow(BadRequestException);
  });

  it.each([[], null, {}, { other: true }])(
    'rejects patch without area fields (%j)',
    (body) => {
      expect(() => parseUpdateAreaBody(body)).toThrow(BadRequestException);
    },
  );

  it('normalizes nullable patch fields and defers the merged CAR rule', () => {
    expect(parseUpdateAreaBody({ origin: 'car_official' })).toEqual({
      origin: 'car_official',
    });
    expect(
      parseUpdateAreaBody({ carCode: null, sourceName: ' ', notes: null }),
    ).toEqual({ carCode: null, sourceName: null, notes: null });
    expect(
      parseUpdateAreaBody({ name: ' Fazenda ', geometry: polygon }),
    ).toEqual({ name: 'Fazenda', geometry: normalized });
  });
});
