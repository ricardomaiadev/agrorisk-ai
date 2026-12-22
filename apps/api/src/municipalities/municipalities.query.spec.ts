import { BadRequestException } from '@nestjs/common';
import {
  parseEditionQuery,
  parseIbgeCode,
  parseMunicipalitiesQuery,
} from './municipalities.query.js';

describe('municipalities request validation', () => {
  it('defaults omitted filters', () => {
    expect(parseMunicipalitiesQuery({})).toEqual({
      state: null,
      year: null,
      q: null,
      bbox: null,
      point: null,
      simplify: 0,
    });
  });

  it('normalizes state and search and accepts coordinate limits', () => {
    expect(
      parseMunicipalitiesQuery({
        state: 'rO',
        year: '01900',
        q: '  Porto Velho  ',
        bbox: ' -180, -90, 180, 90 ',
        lng: '-180',
        lat: '90',
        simplify: '.1',
      }),
    ).toEqual({
      state: 'RO',
      year: 1900,
      q: 'Porto Velho',
      bbox: [-180, -90, 180, 90],
      point: [-180, 90],
      simplify: 0.1,
    });
    expect(parseMunicipalitiesQuery({ lng: '180', lat: '-90' }).point).toEqual([
      180, -90,
    ]);
    expect(parseMunicipalitiesQuery({ lng: '0', lat: '0' }).point).toEqual([
      0, 0,
    ]);
  });

  it.each(['x', 'ABC', '1R', ' R', 'RO\n', 'ÓR', ''])(
    'rejects state %j',
    (state) => {
      expect(() => parseMunicipalitiesQuery({ state })).toThrow(
        BadRequestException,
      );
    },
  );

  it('accepts one to 100 search characters after trimming', () => {
    expect(parseMunicipalitiesQuery({ q: ' a ' }).q).toBe('a');
    expect(
      parseMunicipalitiesQuery({ q: ` ${'a'.repeat(100)} ` }).q,
    ).toHaveLength(100);
  });

  it.each(['', ' \t ', 'a'.repeat(101), 'Porto\0Velho'])(
    'rejects search %j',
    (q) => {
      expect(() => parseMunicipalitiesQuery({ q })).toThrow(BadRequestException);
    },
  );

  it.each([
    '',
    '0,1,2',
    '0,1,2,3,4',
    ',1,2,3',
    '0,1,2, ',
    '0,1,a,3',
    '0,1,Infinity,3',
    '0,NaN,2,3',
    '-181,1,2,3',
    '0,1,181,3',
    '0,-91,2,3',
    '0,1,2,91',
    '2,1,0,3',
    '0,3,2,1',
    '0,1,0,3',
    '0,1,2,1',
  ])('rejects bbox %j', (bbox) => {
    expect(() => parseMunicipalitiesQuery({ bbox })).toThrow(
      BadRequestException,
    );
  });

  it.each([
    { lng: '0' },
    { lat: '0' },
    { lng: '', lat: '0' },
    { lng: '0', lat: ' ' },
    { lng: 'NaN', lat: '0' },
    { lng: '0', lat: '1e999' },
    { lng: 'west', lat: '0' },
    { lng: '180.01', lat: '0' },
    { lng: '-180.01', lat: '0' },
    { lng: '0', lat: '90.01' },
    { lng: '0', lat: '-90.01' },
    { lng: ['0', '1'], lat: '0' },
    { lng: '0', lat: ['0', '1'] },
  ])('rejects point %j', (point) => {
    expect(() => parseMunicipalitiesQuery(point)).toThrow(BadRequestException);
  });

  it('accepts edition limits and decimal simplification values', () => {
    expect(parseEditionQuery({ year: '1900', simplify: '0' })).toEqual({
      year: 1900,
      simplify: 0,
    });
    expect(parseEditionQuery({ year: '2100', simplify: '1e-1' })).toEqual({
      year: 2100,
      simplify: 0.1,
    });
  });

  it.each([
    '1899',
    '2101',
    '2025.0',
    '2025.5',
    '2e3',
    '0x7e9',
    ' 2025',
    '2025\n',
    '+2025',
    '202x',
    '',
  ])('rejects year %j', (year) => {
    expect(() => parseEditionQuery({ year })).toThrow(BadRequestException);
  });

  it.each([
    '-0.0001',
    '0.1001',
    'NaN',
    'Infinity',
    '1e999',
    '0x0',
    '0,01',
    '',
    ' ',
  ])('rejects simplify %j', (simplify) => {
    expect(() => parseEditionQuery({ simplify })).toThrow(BadRequestException);
  });

  it.each([
    { state: ['RO', 'SP'] },
    { year: ['2024', '2025'] },
    { q: ['a', 'b'] },
    { bbox: ['0,1,2,3', '1,2,3,4'] },
    { simplify: ['0', '.1'] },
  ])('rejects multiple values for a single filter %j', (query) => {
    expect(() => parseMunicipalitiesQuery(query)).toThrow(BadRequestException);
  });

  it('preserves seven-digit codes as strings', () => {
    expect(parseIbgeCode('1100205')).toBe('1100205');
    expect(parseIbgeCode('0012345')).toBe('0012345');
  });

  it.each([
    '',
    '110020',
    '11002055',
    '110020x',
    '+100205',
    ' 1100205',
    '1100205\n',
    '１100205',
  ])('rejects ibgeCode %j', (code) => {
    expect(() => parseIbgeCode(code)).toThrow(BadRequestException);
  });
});
