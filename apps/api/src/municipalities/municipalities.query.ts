import { BadRequestException } from '@nestjs/common';

export type Position = [number, number];
export type Bbox = [number, number, number, number];

export interface EditionQuery {
  year: number | null;
  simplify: number;
}

export interface MunicipalitiesQuery extends EditionQuery {
  state: string | null;
  q: string | null;
  bbox: Bbox | null;
  point: Position | null;
}

function optionalString(value: unknown, field: string): string | null {
  if (value === undefined) return null;
  if (typeof value !== 'string') {
    throw new BadRequestException(`${field} must be a single string`);
  }
  return value;
}

function numberInRange(value: string, min: number, max: number, field: string) {
  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu;
  const number = Number(value);
  if (
    !decimal.test(value.trim()) ||
    !Number.isFinite(number) ||
    number < min ||
    number > max
  ) {
    throw new BadRequestException(
      `${field} must be a number between ${min} and ${max}`,
    );
  }
  return number;
}

export function parseEditionQuery(
  query: Record<string, unknown>,
): EditionQuery {
  const yearText = optionalString(query.year, 'year');
  const year = Number(yearText);
  if (
    yearText !== null &&
    (!/^\d+$/u.test(yearText) || year < 1900 || year > 2100)
  ) {
    throw new BadRequestException(
      'year must be an integer between 1900 and 2100',
    );
  }

  const simplify = optionalString(query.simplify, 'simplify');
  return {
    year: yearText === null ? null : year,
    simplify:
      simplify === null ? 0 : numberInRange(simplify, 0, 0.1, 'simplify'),
  };
}

function parseBbox(value: unknown): Bbox | null {
  const bbox = optionalString(value, 'bbox');
  if (bbox === null) return null;

  const parts = bbox.split(',');
  if (parts.length !== 4) {
    throw new BadRequestException(
      'bbox must contain minLng,minLat,maxLng,maxLat',
    );
  }
  const minLng = numberInRange(parts[0], -180, 180, 'bbox minLng');
  const minLat = numberInRange(parts[1], -90, 90, 'bbox minLat');
  const maxLng = numberInRange(parts[2], -180, 180, 'bbox maxLng');
  const maxLat = numberInRange(parts[3], -90, 90, 'bbox maxLat');
  if (minLng >= maxLng || minLat >= maxLat) {
    throw new BadRequestException(
      'bbox minimums must be less than its maximums',
    );
  }
  return [minLng, minLat, maxLng, maxLat];
}

function parsePoint(query: Record<string, unknown>): Position | null {
  const lng = optionalString(query.lng, 'lng');
  const lat = optionalString(query.lat, 'lat');
  if (lng === null && lat === null) return null;
  if (lng === null || lat === null) {
    throw new BadRequestException('lng and lat must be provided together');
  }
  return [
    numberInRange(lng, -180, 180, 'lng'),
    numberInRange(lat, -90, 90, 'lat'),
  ];
}

export function parseMunicipalitiesQuery(
  query: Record<string, unknown>,
): MunicipalitiesQuery {
  const state = optionalString(query.state, 'state');
  if (state !== null && !/^[A-Za-z]{2}$/u.test(state)) {
    throw new BadRequestException('state must contain two ASCII letters');
  }

  const q = optionalString(query.q, 'q')?.trim() ?? null;
  if (q !== null && (q.length < 1 || q.length > 100)) {
    throw new BadRequestException(
      'q must contain between 1 and 100 characters',
    );
  }
  if (q !== null && q.includes('\0')) {
    throw new BadRequestException('q must not contain NUL characters');
  }

  return {
    ...parseEditionQuery(query),
    state: state?.toUpperCase() ?? null,
    q,
    bbox: parseBbox(query.bbox),
    point: parsePoint(query),
  };
}

export function parseIbgeCode(value: string): string {
  if (!/^[0-9]{7}$/u.test(value)) {
    throw new BadRequestException('ibgeCode must contain seven digits');
  }
  return value;
}
