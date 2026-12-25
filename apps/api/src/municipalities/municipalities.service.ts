import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import type {
  Bbox,
  EditionQuery,
  MunicipalitiesQuery,
  Position,
} from './municipalities.query.js';

export interface MunicipalityFeature {
  type: 'Feature';
  id: string;
  bbox: Bbox;
  geometry: { type: 'MultiPolygon'; coordinates: Position[][][] };
  properties: {
    ibgeCode: string;
    name: string;
    stateAbbr: string;
    sourceYear: number;
    areaKm2: number;
    centroid: Position;
  };
}

export interface MunicipalitiesFeatureCollection {
  type: 'FeatureCollection';
  bbox?: Bbox;
  metadata: {
    crs: 'EPSG:4326';
    count: number;
    sourceYear: number | null;
    filters: MunicipalitiesQuery;
  };
  features: MunicipalityFeature[];
}

interface MunicipalityRow {
  ibge_code: string;
  name: string;
  state_abbr: string;
  source_year: number;
  geometry: MunicipalityFeature['geometry'];
  area_km2: number;
  centroid: Position;
  bbox: Bbox;
}

function toFeature(row: MunicipalityRow): MunicipalityFeature {
  return {
    type: 'Feature',
    id: row.ibge_code,
    bbox: row.bbox,
    geometry: row.geometry,
    properties: {
      ibgeCode: row.ibge_code,
      name: row.name,
      stateAbbr: row.state_abbr,
      sourceYear: row.source_year,
      areaKm2: row.area_km2,
      centroid: row.centroid,
    },
  };
}

function collectionBbox(features: MunicipalityFeature[]): Bbox | undefined {
  const [first] = features;
  if (!first) return undefined;

  const bbox: Bbox = [...first.bbox];
  for (const {
    bbox: [minLng, minLat, maxLng, maxLat],
  } of features) {
    bbox[0] = Math.min(bbox[0], minLng);
    bbox[1] = Math.min(bbox[1], minLat);
    bbox[2] = Math.max(bbox[2], maxLng);
    bbox[3] = Math.max(bbox[3], maxLat);
  }
  return bbox;
}

@Injectable()
export class MunicipalitiesService {
  private readonly logger = new Logger(MunicipalitiesService.name);

  constructor(private readonly database: DatabaseService) {}

  async findAll(
    filters: MunicipalitiesQuery,
  ): Promise<MunicipalitiesFeatureCollection> {
    const params: (number | string)[] = [filters.simplify];
    const bind = (value: number | string) => `$${params.push(value)}`;
    const conditions: string[] = [];

    const state = filters.state === null ? null : bind(filters.state);
    if (state !== null) conditions.push(`m.state_abbr = ${state}`);

    const year =
      filters.year === null
        ? `(SELECT MAX(edition.source_year) FROM geo.municipalities AS edition WHERE edition.state_abbr = ${state === null ? 'm.state_abbr' : state})`
        : bind(filters.year);
    conditions.push(`m.source_year = ${year}`);

    if (filters.q !== null) {
      const pattern = `%${filters.q.replace(/[\\%_]/gu, '\\$&')}%`;
      conditions.push(
        String.raw`(m.name ILIKE ${bind(pattern)} ESCAPE E'\\' OR m.ibge_code = ${bind(filters.q)})`,
      );
    }
    if (filters.bbox !== null) {
      const [minLng, minLat, maxLng, maxLat] = filters.bbox.map(bind);
      conditions.push(
        `ST_Intersects(m.geom, ST_Transform(ST_MakeEnvelope(${minLng}, ${minLat}, ${maxLng}, ${maxLat}, 4326), 4674))`,
      );
    }
    if (filters.point !== null) {
      const [lng, lat] = filters.point.map(bind);
      conditions.push(
        `ST_Covers(m.geom, ST_Transform(ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326), 4674))`,
      );
    }

    const features = await this.selectFeatures(
      conditions.join('\n          AND '),
      params,
    );
    const bbox = collectionBbox(features);
    const distinctYears = new Set(
      features.map((feature) => feature.properties.sourceYear),
    );
    const sourceYear =
      distinctYears.size === 1
        ? [...distinctYears][0]
        : features.length === 0
          ? (filters.year ?? null)
          : null;
    return {
      type: 'FeatureCollection',
      ...(bbox && { bbox }),
      metadata: {
        crs: 'EPSG:4326',
        count: features.length,
        sourceYear,
        filters,
      },
      features,
    };
  }

  async findByIbgeCode(
    ibgeCode: string,
    { year, simplify }: EditionQuery,
  ): Promise<MunicipalityFeature> {
    const [feature] = await this.selectFeatures(
      `m.ibge_code = $2
          AND m.source_year = COALESCE($3::smallint, (
            SELECT MAX(edition.source_year) FROM geo.municipalities AS edition
            WHERE edition.ibge_code = $2
          ))`,
      [simplify, ibgeCode, year],
    );
    if (!feature) throw new NotFoundException('Municipality not found');
    return feature;
  }

  private async selectFeatures(
    where: string,
    params: readonly unknown[],
  ): Promise<MunicipalityFeature[]> {
    const sql = `
      WITH municipalities_4326 AS MATERIALIZED (
        SELECT m.ibge_code, m.name, TRIM(m.state_abbr) AS state_abbr, m.source_year,
               ST_Transform(m.geom, 4326) AS geom_4326
        FROM geo.municipalities AS m
        WHERE ${where}
      ),
      prepared_geometries AS MATERIALIZED (
        SELECT *, ST_PointOnSurface(geom_4326) AS pt,
               CASE WHEN $1::double precision > 0
                 THEN ST_Multi(ST_SimplifyPreserveTopology(geom_4326, $1))
                 ELSE geom_4326
               END AS base_output_geom
        FROM municipalities_4326
      ),
      feature_geometries AS MATERIALIZED (
        SELECT *,
               COALESCE(
                 NULLIF(
                   ST_Multi(ST_ForcePolygonCCW(ST_CollectionExtract(ST_ReducePrecision(base_output_geom, 1e-6), 3))),
                   ST_GeomFromText('MULTIPOLYGON EMPTY', 4326)
                 ),
                 ST_Multi(ST_ForcePolygonCCW(base_output_geom))
               ) AS output_geom
        FROM prepared_geometries
      )
      SELECT m.ibge_code, m.name, m.state_abbr, m.source_year,
             ST_AsGeoJSON(output_geom, 6)::json AS geometry,
             ROUND((ST_Area(geom_4326::geography) / 1000000.0)::numeric, 2)::double precision AS area_km2,
             ARRAY[
               ROUND(ST_X(pt)::numeric, 6)::double precision,
               ROUND(ST_Y(pt)::numeric, 6)::double precision
             ] AS centroid,
             ARRAY[
               ROUND(ST_XMin(output_geom)::numeric, 6)::double precision,
               ROUND(ST_YMin(output_geom)::numeric, 6)::double precision,
               ROUND(ST_XMax(output_geom)::numeric, 6)::double precision,
               ROUND(ST_YMax(output_geom)::numeric, 6)::double precision
             ] AS bbox
      FROM feature_geometries AS m
      ORDER BY m.name ASC, m.ibge_code ASC`;

    let result;
    try {
      result = await this.database.query<MunicipalityRow>(sql, params);
    } catch {
      const message = 'Municipalities database query failed';
      this.logger.warn(message);
      throw new ServiceUnavailableException(message);
    }
    return result.rows.map(toFeature);
  }
}
