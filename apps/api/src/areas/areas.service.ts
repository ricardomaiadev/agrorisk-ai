import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { QueryResultRow } from 'pg';
import { DatabaseService } from '../database/database.service.js';
import {
  areaFeaturesSql,
  inputGeometryCte,
  toStoredGeometry,
} from './areas.sql.js';
import {
  requireCarMetadata,
  type AreaGeometry,
  type AreaOrigin,
  type AreasQuery,
  type Bbox,
  type CreateAreaBody,
  type Position,
  type UpdateAreaBody,
} from './areas.validation.js';

interface IntersectedMunicipality {
  ibgeCode: string;
  name: string;
  stateAbbr: string;
  sourceYear: number;
  intersectionAreaHa: number;
  percentageOfArea: number;
}

interface CoverageInfo {
  status: 'full' | 'partial' | 'outside_coverage';
  coveredAreaHa: number;
  coveragePercentage: number;
  importedStates: string[];
  message: string;
}

export interface AreaPreviewFeature {
  type: 'Feature';
  bbox: Bbox;
  geometry: AreaGeometry;
  properties: {
    areaHa: number;
    areaKm2: number;
    centroid: Position;
    municipalities: IntersectedMunicipality[];
    coverage: CoverageInfo;
  };
}

export interface AreaFeature extends AreaPreviewFeature {
  id: string;
  properties: AreaPreviewFeature['properties'] & {
    id: string;
    name: string;
    origin: AreaOrigin;
    carCode: string | null;
    sourceName: string | null;
    notes: string | null;
    createdAt: string;
    updatedAt: string;
  };
}

export interface AreasFeatureCollection {
  type: 'FeatureCollection';
  bbox?: Bbox;
  metadata: { crs: 'EPSG:4326'; count: number; filters: AreasQuery };
  features: AreaFeature[];
}

interface PreviewRow {
  bbox: Bbox;
  geometry: AreaGeometry;
  area_ha: number;
  area_km2: number;
  centroid: Position;
  municipalities: IntersectedMunicipality[];
  imported_states: string[];
  covered_area_ha: number;
  coverage_percentage: number;
  coverage_status?: 'full' | 'partial' | 'outside_coverage';
}

interface AreaOriginRow {
  origin: AreaOrigin;
  car_code: string | null;
  source_name: string | null;
}

interface AreaRow extends PreviewRow, AreaOriginRow {
  id: string;
  name: string;
  notes: string | null;
  created_at: Date;
  updated_at: Date;
}

const INVALID_GEOMETRY =
  'Geometry must be a valid, non-empty MultiPolygon with positive area';
const AREA_NOT_FOUND = 'Area not found';

function coverageInfo(row: PreviewRow): CoverageInfo {
  const {
    covered_area_ha: coveredAreaHa,
    coverage_percentage: coveragePercentage,
    coverage_status: rawStatus,
    imported_states: importedStates,
  } = row;
  const coverage = { coveredAreaHa, coveragePercentage, importedStates };
  const states = importedStates.join(', ') || 'nenhuma';
  const noData = 'Ausência de dados não implica ausência de ocorrências.';
  const status =
    rawStatus ??
    (row.municipalities.length === 0 || coveredAreaHa <= 0
      ? 'outside_coverage'
      : coveragePercentage >= 100
        ? 'full'
        : 'partial');

  if (status === 'outside_coverage') {
    return {
      ...coverage,
      status: 'outside_coverage',
      message: `Área fora da cobertura territorial dos dados importados (UFs disponíveis: ${states}). ${noData}`,
    };
  }
  if (status === 'full') {
    return {
      ...coverage,
      status: 'full',
      message: `Área integralmente coberta pela malha territorial importada (${importedStates.join(', ')}).`,
    };
  }
  return {
    ...coverage,
    status: 'partial',
    message: `Área parcialmente fora da cobertura territorial dos dados importados (${coveragePercentage}% coberto; UFs disponíveis: ${states}). ${noData}`,
  };
}

function toPreviewFeature(row: PreviewRow): AreaPreviewFeature {
  return {
    type: 'Feature',
    bbox: row.bbox,
    geometry: row.geometry,
    properties: {
      areaHa: row.area_ha,
      areaKm2: row.area_km2,
      centroid: row.centroid,
      municipalities: row.municipalities,
      coverage: coverageInfo(row),
    },
  };
}

function toFeature(row: AreaRow): AreaFeature {
  const preview = toPreviewFeature(row);
  return {
    ...preview,
    id: row.id,
    properties: {
      ...preview.properties,
      id: row.id,
      name: row.name,
      origin: row.origin,
      carCode: row.car_code,
      sourceName: row.source_name,
      notes: row.notes,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    },
  };
}

function collectionBbox(features: AreaFeature[]): Bbox | undefined {
  const [first, ...rest] = features;
  if (!first) return undefined;

  const bbox: Bbox = [...first.bbox];
  for (const {
    bbox: [minLng, minLat, maxLng, maxLat],
  } of rest) {
    bbox[0] = Math.min(bbox[0], minLng);
    bbox[1] = Math.min(bbox[1], minLat);
    bbox[2] = Math.max(bbox[2], maxLng);
    bbox[3] = Math.max(bbox[3], maxLat);
  }
  return bbox;
}

@Injectable()
export class AreasService {
  private readonly logger = new Logger(AreasService.name);

  constructor(private readonly database: DatabaseService) {}

  async findAll(filters: AreasQuery): Promise<AreasFeatureCollection> {
    const params: (string | number)[] = [];
    const bind = (value: string | number) => `$${params.push(value)}`;
    const conditions: string[] = [];

    if (filters.origin !== null)
      conditions.push(`a.origin = ${bind(filters.origin)}`);
    if (filters.q !== null) {
      const pattern = bind(`%${filters.q.replace(/[\\%_]/gu, '\\$&')}%`);
      conditions.push(
        String.raw`(a.name ILIKE ${pattern} ESCAPE E'\\' OR a.car_code ILIKE ${pattern} ESCAPE E'\\')`,
      );
    }
    if (filters.bbox !== null) {
      const [minLng, minLat, maxLng, maxLat] = filters.bbox.map(bind);
      conditions.push(
        `ST_Intersects(a.geom, ST_Transform(ST_MakeEnvelope(${minLng}, ${minLat}, ${maxLng}, ${maxLat}, 4326), 4674))`,
      );
    }

    const rows = await this.query<AreaRow>(
      `
      WITH input_areas AS (
        SELECT a.*, a.geom AS geom_4674
        FROM geo.areas_of_interest AS a
        ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
      ),
      ${areaFeaturesSql(true)}
      ORDER BY a.created_at DESC, a.id ASC`,
      params,
    );
    const features = rows.map(toFeature);
    const bbox = collectionBbox(features);
    return {
      type: 'FeatureCollection',
      ...(bbox && { bbox }),
      metadata: { crs: 'EPSG:4326', count: features.length, filters },
      features,
    };
  }

  async findById(id: string): Promise<AreaFeature> {
    const [row] = await this.query<AreaRow>(
      `
      WITH input_areas AS (
        SELECT a.*, a.geom AS geom_4674
        FROM geo.areas_of_interest AS a WHERE a.id = $1
      ),
      ${areaFeaturesSql(true)}`,
      [id],
    );
    if (!row) throw new NotFoundException(AREA_NOT_FOUND);
    return toFeature(row);
  }

  async preview(geometry: AreaGeometry): Promise<AreaPreviewFeature> {
    const [row] = await this.query<PreviewRow>(
      `
      WITH ${inputGeometryCte},
      input_areas AS (SELECT geom_4674 FROM validated_geometry),
      ${areaFeaturesSql(false)}`,
      [JSON.stringify(geometry)],
    );
    if (!row) throw new BadRequestException(INVALID_GEOMETRY);
    return toPreviewFeature(row);
  }

  async create(payload: CreateAreaBody): Promise<AreaFeature> {
    const { name, origin, carCode, sourceName, notes, geometry } = payload;
    requireCarMetadata(origin, carCode, sourceName);
    const [row] = await this.query<AreaRow>(
      `
      WITH ${inputGeometryCte},
      input_areas AS (
        INSERT INTO geo.areas_of_interest (name, origin, car_code, source_name, notes, geom)
        SELECT $2, $3, $4, $5, $6, geom_4674 FROM validated_geometry
        RETURNING *, geom AS geom_4674
      ),
      ${areaFeaturesSql(true)}`,
      [JSON.stringify(geometry), name, origin, carCode, sourceName, notes],
      true,
    );
    if (!row) throw new BadRequestException(INVALID_GEOMETRY);
    return toFeature(row);
  }

  async update(id: string, patch: UpdateAreaBody): Promise<AreaFeature> {
    const [existing] = await this.query<AreaOriginRow>(
      'SELECT origin, car_code, source_name FROM geo.areas_of_interest WHERE id = $1',
      [id],
    );
    if (!existing) throw new NotFoundException(AREA_NOT_FOUND);
    requireCarMetadata(
      patch.origin ?? existing.origin,
      patch.carCode === undefined ? existing.car_code : patch.carCode,
      patch.sourceName === undefined ? existing.source_name : patch.sourceName,
    );

    const params: (string | null)[] = [id];
    const assignments = ['updated_at = now()'];
    const fields = {
      name: 'name',
      origin: 'origin',
      carCode: 'car_code',
      sourceName: 'source_name',
      notes: 'notes',
    } as const;
    for (const [field, column] of Object.entries(fields)) {
      const value = patch[field as keyof typeof fields];
      if (value !== undefined)
        assignments.push(`${column} = $${params.push(value)}`);
    }
    if (patch.geometry !== undefined) {
      const geometry = JSON.stringify(patch.geometry);
      const [valid] = await this.query<{ valid: boolean }>(
        `
        WITH ${inputGeometryCte}
        SELECT EXISTS (SELECT 1 FROM validated_geometry) AS valid`,
        [geometry],
      );
      if (!valid?.valid) throw new BadRequestException(INVALID_GEOMETRY);
      assignments.push(
        `geom = ${toStoredGeometry(`$${params.push(geometry)}`)}`,
      );
    }

    // Update only supplied fields. The CAR check constraint also guards against
    // another request changing the origin or CAR code after the initial read.
    const [row] = await this.query<AreaRow>(
      `
      WITH input_areas AS (
        UPDATE geo.areas_of_interest
        SET ${assignments.join(', ')}
        WHERE id = $1
        RETURNING *, geom AS geom_4674
      ),
      ${areaFeaturesSql(true)}`,
      params,
      true,
    );
    if (!row) throw new NotFoundException(AREA_NOT_FOUND);
    return toFeature(row);
  }

  async remove(id: string): Promise<void> {
    const [row] = await this.query<{ id: string }>(
      'DELETE FROM geo.areas_of_interest WHERE id = $1 RETURNING id',
      [id],
    );
    if (!row) throw new NotFoundException(AREA_NOT_FOUND);
  }

  private async query<Row extends QueryResultRow>(
    sql: string,
    params: readonly unknown[],
    write = false,
  ): Promise<Row[]> {
    try {
      return (await this.database.query<Row>(sql, params)).rows;
    } catch (error) {
      if (
        write &&
        typeof error === 'object' &&
        error !== null &&
        'code' in error
      ) {
        if (error.code === '23505') {
          throw new ConflictException(
            'A property with this CAR code already exists',
          );
        }
        if (
          error.code === '23514' &&
          'constraint' in error &&
          error.constraint === 'areas_of_interest_car_code_check'
        ) {
          requireCarMetadata('car_official', null, null);
        }
      }
      const message = 'Areas database query failed';
      this.logger.warn(message);
      throw new ServiceUnavailableException(message);
    }
  }
}
