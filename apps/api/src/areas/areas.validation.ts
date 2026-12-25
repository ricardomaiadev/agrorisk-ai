import { BadRequestException } from '@nestjs/common';

export type AreaOrigin = 'drawn' | 'imported' | 'car_official';
export type Position = [number, number];
export type Bbox = [number, number, number, number];

export interface AreaGeometry {
  type: 'MultiPolygon';
  coordinates: Position[][][];
}

export interface AreasQuery {
  origin: AreaOrigin | null;
  q: string | null;
  bbox: Bbox | null;
}

export interface CreateAreaBody {
  name: string;
  origin: AreaOrigin;
  carCode: string | null;
  sourceName: string | null;
  notes: string | null;
  geometry: AreaGeometry;
}

export type UpdateAreaBody = Partial<CreateAreaBody>;

function object(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new BadRequestException(`${field} must be an object`);
  }
  return value as Record<string, unknown>;
}

function string(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new BadRequestException(`${field} must be a single string`);
  }
  if (value.includes('\0')) {
    throw new BadRequestException(`${field} must not contain NUL characters`);
  }
  return value;
}

function trimmedString(
  value: unknown,
  field: string,
  min: number,
  max: number,
): string {
  const result = string(value, field).trim();
  // PostgreSQL char_length counts Unicode code points.
  const length = Array.from(result).length;
  if (length < min || length > max) {
    throw new BadRequestException(
      `${field} must contain between ${min} and ${max} characters`,
    );
  }
  return result;
}

function nullableString(value: unknown, field: string, max: number) {
  return value === null ? null : trimmedString(value, field, 0, max) || null;
}

function parseOrigin(value: unknown): AreaOrigin {
  const origin = string(value, 'origin');
  if (
    origin !== 'drawn' &&
    origin !== 'imported' &&
    origin !== 'car_official'
  ) {
    throw new BadRequestException(
      'origin must be drawn, imported or car_official',
    );
  }
  return origin;
}

const MAX_POLYGONS = 100;
const MAX_RINGS = 250;
const MAX_POSITIONS = 10_000;
const CANONICAL_CAR_CODE = /^[A-Z]{2}-[0-9]{7}-[A-Z0-9]{8,64}$/u;

export function normalizeCarCode(carCode: string | null): string | null {
  return carCode === null ? null : carCode.trim().toUpperCase();
}

export function requireCarMetadata(
  origin: AreaOrigin,
  carCode: string | null,
  sourceName: string | null,
) {
  if (origin === 'car_official') {
    if (!carCode) {
      throw new BadRequestException(
        'carCode is required for car_official areas',
      );
    }
    if (!CANONICAL_CAR_CODE.test(carCode)) {
      throw new BadRequestException(
        'carCode must follow the canonical format UF-0000000-XXXXXXXX',
      );
    }
    if (!sourceName) {
      throw new BadRequestException(
        'sourceName is required for car_official areas to document provenance',
      );
    }
    return;
  }
  if (carCode !== null) {
    throw new BadRequestException(
      'carCode is only allowed for car_official areas',
    );
  }
}

export function parseAreaId(id: string): string {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(
      string(id, 'id'),
    )
  ) {
    throw new BadRequestException('id must be a UUID');
  }
  return id;
}

function parseBbox(value: unknown): Bbox {
  const parts = string(value, 'bbox').split(',');
  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu;
  if (parts.length !== 4 || parts.some((part) => !decimal.test(part.trim()))) {
    throw new BadRequestException(
      'bbox must contain minLng,minLat,maxLng,maxLat',
    );
  }
  const numbers = parts.map(Number);
  const [minLng, minLat, maxLng, maxLat] = numbers;
  if (
    !numbers.every(Number.isFinite) ||
    minLng < -180 ||
    maxLng > 180 ||
    minLng >= maxLng ||
    minLat < -90 ||
    maxLat > 90 ||
    minLat >= maxLat
  ) {
    throw new BadRequestException(
      'bbox must be ordered and within longitude and latitude limits',
    );
  }
  return [minLng, minLat, maxLng, maxLat];
}

export function parseAreasQuery(query: Record<string, unknown>): AreasQuery {
  return {
    origin: query.origin === undefined ? null : parseOrigin(query.origin),
    q: query.q === undefined ? null : trimmedString(query.q, 'q', 1, 100),
    bbox: query.bbox === undefined ? null : parseBbox(query.bbox),
  };
}

function parsePosition(value: unknown): Position {
  if (Array.isArray(value) && value.length >= 2) {
    const [lng, lat]: unknown[] = value;
    if (
      typeof lng === 'number' &&
      Number.isFinite(lng) &&
      lng >= -180 &&
      lng <= 180 &&
      typeof lat === 'number' &&
      Number.isFinite(lat) &&
      lat >= -90 &&
      lat <= 90
    ) {
      return [lng, lat];
    }
  }
  throw new BadRequestException(
    'Geometry positions must contain valid longitude and latitude numbers',
  );
}

interface GeometryStats {
  polygons: number;
  rings: number;
  positions: number;
}

function parseRing(value: unknown, stats: GeometryStats): Position[] {
  if (!Array.isArray(value) || value.length < 4) {
    throw new BadRequestException(
      'Geometry rings must contain at least four positions',
    );
  }
  stats.rings += 1;
  if (stats.rings > MAX_RINGS) {
    throw new BadRequestException(
      `Geometry must not contain more than ${MAX_RINGS} rings`,
    );
  }
  stats.positions += value.length;
  if (stats.positions > MAX_POSITIONS) {
    throw new BadRequestException(
      `Geometry must not contain more than ${MAX_POSITIONS} positions`,
    );
  }
  const ring = Array.from(value, parsePosition);
  const [firstLng, firstLat] = ring[0];
  const [lastLng, lastLat] = ring[ring.length - 1];
  if (firstLng !== lastLng || firstLat !== lastLat) {
    throw new BadRequestException('Geometry rings must be closed');
  }
  return ring;
}

function parsePolygon(value: unknown, stats: GeometryStats): Position[][] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new BadRequestException(
      'Geometry polygons must contain at least one ring',
    );
  }
  stats.polygons += 1;
  if (stats.polygons > MAX_POLYGONS) {
    throw new BadRequestException(
      `Geometry must not contain more than ${MAX_POLYGONS} polygons`,
    );
  }
  return Array.from(value, (ring) => parseRing(ring, stats));
}

export function parseAreaGeometry(raw: unknown): AreaGeometry {
  const { type, coordinates } = object(raw, 'geometry');
  const stats: GeometryStats = { polygons: 0, rings: 0, positions: 0 };
  switch (string(type, 'geometry type')) {
    case 'Polygon':
      return {
        type: 'MultiPolygon',
        coordinates: [parsePolygon(coordinates, stats)],
      };
    case 'MultiPolygon':
      if (!Array.isArray(coordinates) || coordinates.length === 0) {
        throw new BadRequestException(
          'MultiPolygon must contain at least one polygon',
        );
      }
      if (coordinates.length > MAX_POLYGONS) {
        throw new BadRequestException(
          `Geometry must not contain more than ${MAX_POLYGONS} polygons`,
        );
      }
      return {
        type: 'MultiPolygon',
        coordinates: Array.from(coordinates, (poly) =>
          parsePolygon(poly, stats),
        ),
      };
    default:
      throw new BadRequestException(
        'Geometry must be a Polygon or MultiPolygon',
      );
  }
}

export function parsePreviewAreaBody(body: unknown): {
  geometry: AreaGeometry;
} {
  return { geometry: parseAreaGeometry(object(body, 'body').geometry) };
}

export function parseCreateAreaBody(body: unknown): CreateAreaBody {
  const raw = object(body, 'body');
  const name = trimmedString(raw.name, 'name', 1, 120);
  const origin = parseOrigin(raw.origin);
  const carCode = normalizeCarCode(
    nullableString(raw.carCode ?? null, 'carCode', 80),
  );
  const sourceName = nullableString(raw.sourceName ?? null, 'sourceName', 160);
  requireCarMetadata(origin, carCode, sourceName);
  return {
    name,
    origin,
    carCode,
    sourceName,
    notes: nullableString(raw.notes ?? null, 'notes', 2000),
    geometry: parseAreaGeometry(raw.geometry),
  };
}

export function parseUpdateAreaBody(body: unknown): UpdateAreaBody {
  const raw = object(body, 'body');
  const patch: UpdateAreaBody = {};
  if (Object.hasOwn(raw, 'name'))
    patch.name = trimmedString(raw.name, 'name', 1, 120);
  if (Object.hasOwn(raw, 'origin')) patch.origin = parseOrigin(raw.origin);
  if (Object.hasOwn(raw, 'carCode'))
    patch.carCode = normalizeCarCode(nullableString(raw.carCode, 'carCode', 80));
  if (Object.hasOwn(raw, 'sourceName'))
    patch.sourceName = nullableString(raw.sourceName, 'sourceName', 160);
  if (Object.hasOwn(raw, 'notes'))
    patch.notes = nullableString(raw.notes, 'notes', 2000);
  if (Object.hasOwn(raw, 'geometry'))
    patch.geometry = parseAreaGeometry(raw.geometry);
  if (Object.keys(patch).length === 0) {
    throw new BadRequestException('Provide at least one area field to update');
  }
  return patch;
}
