export type DataQualityStatus = 'healthy' | 'degraded';
export type DataQualityCheckStatus = 'pass' | 'fail';

export interface DataQualityCheck {
  code: string;
  label: string;
  status: DataQualityCheckStatus;
  details: Record<string, number | string | boolean | null>;
  message: string;
}

export interface DataQualityResponse {
  status: DataQualityStatus;
  checkedAt: string;
  passedChecks: number;
  totalChecks: number;
  checks: DataQualityCheck[];
}

export interface Queryable {
  query<Row extends Record<string, unknown>>(
    sql: string,
  ): Promise<{ rows: Row[] }>;
}

const geometryCountsSql = `
  count(*)::integer AS total,
  count(*) FILTER (WHERE ST_IsEmpty(geom))::integer AS empty,
  count(*) FILTER (WHERE NOT ST_IsValid(geom))::integer AS invalid,
  count(*) FILTER (WHERE ST_SRID(geom) <> 4674)::integer AS wrong_srid,
  count(*) FILTER (WHERE ST_GeometryType(geom) <> 'ST_MultiPolygon')::integer AS wrong_type,
  count(*) FILTER (WHERE CASE
    WHEN ST_SRID(geom) = 4674 AND ST_GeometryType(geom) = 'ST_MultiPolygon'
      AND ST_IsValid(geom)
    THEN ST_Area(ST_Transform(geom, 4326)::geography) <= 0
    ELSE false
  END)::integer AS non_positive_area`;

export const municipalitiesQualitySql = `
  SELECT ${geometryCountsSql},
    (count(*) - count(DISTINCT (ibge_code, source_year)))::integer AS duplicates
  FROM geo.municipalities`;

export const areasQualitySql = `
  SELECT ${geometryCountsSql}
  FROM geo.areas_of_interest`;

export const spatialIndexesSql = `
  SELECT
    EXISTS (
      SELECT 1
      FROM pg_index AS idx
      JOIN pg_class AS i ON i.oid = idx.indexrelid
      JOIN pg_class AS t ON t.oid = idx.indrelid
      JOIN pg_namespace AS n ON n.oid = t.relnamespace
      JOIN pg_am AS am ON am.oid = i.relam
      JOIN pg_attribute AS a ON a.attrelid = t.oid AND a.attnum = idx.indkey[0]
      WHERE n.nspname = 'geo'
        AND t.relname = 'municipalities'
        AND i.relname = 'municipalities_geom_gist'
        AND am.amname = 'gist'
        AND a.attname = 'geom'
        AND idx.indisvalid
        AND idx.indisready
        AND idx.indpred IS NULL
    ) AS municipalities_geom_gist,
    EXISTS (
      SELECT 1
      FROM pg_index AS idx
      JOIN pg_class AS i ON i.oid = idx.indexrelid
      JOIN pg_class AS t ON t.oid = idx.indrelid
      JOIN pg_namespace AS n ON n.oid = t.relnamespace
      JOIN pg_am AS am ON am.oid = i.relam
      JOIN pg_attribute AS a ON a.attrelid = t.oid AND a.attnum = idx.indkey[0]
      WHERE n.nspname = 'geo'
        AND t.relname = 'areas_of_interest'
        AND i.relname = 'areas_of_interest_geom_gist'
        AND am.amname = 'gist'
        AND a.attname = 'geom'
        AND idx.indisvalid
        AND idx.indisready
        AND idx.indpred IS NULL
    ) AS areas_of_interest_geom_gist`;

export const lineageConsistencySql = `
  WITH actual AS (
    SELECT TRIM(state_abbr) AS scope_key, source_year::text AS edition,
      count(*)::integer AS feature_count
    FROM geo.municipalities
    GROUP BY TRIM(state_abbr), source_year
  ), published AS (
    SELECT id, scope_key, edition, validated_feature_count
    FROM geo.dataset_editions
    WHERE dataset_key = 'ibge_municipalities' AND status = 'published'
  )
  SELECT
    count(actual.scope_key)::integer AS actual_groups,
    count(*) FILTER (WHERE actual.scope_key IS NOT NULL AND published.id IS NULL)::integer AS missing_editions,
    count(*) FILTER (
      WHERE (actual.scope_key IS NULL AND published.id IS NOT NULL)
         OR (published.validated_feature_count <> actual.feature_count)
    )::integer AS mismatched_counts
  FROM actual
  FULL OUTER JOIN published USING (scope_key, edition)`;

type GeometryCounts = {
  total: number;
  empty: number;
  invalid: number;
  wrong_srid: number;
  wrong_type: number;
  non_positive_area: number;
};
type MunicipalityCounts = GeometryCounts & { duplicates: number };
type SpatialIndexes = {
  municipalities_geom_gist: boolean;
  areas_of_interest_geom_gist: boolean;
};
type LineageCounts = {
  actual_groups: number;
  missing_editions: number;
  mismatched_counts: number;
};

function geometryPasses(counts: GeometryCounts) {
  return (
    counts.empty === 0 &&
    counts.invalid === 0 &&
    counts.wrong_srid === 0 &&
    counts.wrong_type === 0 &&
    counts.non_positive_area === 0
  );
}

export function buildDataQualityReport({
  municipalities,
  areas,
  indexes,
  lineage,
  checkedAt,
}: {
  municipalities: MunicipalityCounts;
  areas: GeometryCounts;
  indexes: SpatialIndexes;
  lineage: LineageCounts;
  checkedAt: string;
}): DataQualityResponse {
  const checks: DataQualityCheck[] = [
    {
      code: 'municipalities_geometry_integrity',
      label: 'Integridade das geometrias municipais',
      status:
        geometryPasses(municipalities) && municipalities.duplicates === 0
          ? 'pass'
          : 'fail',
      details: { ...municipalities },
      message:
        'Verifica geometrias MultiPolygon válidas no SRID 4674, área positiva e códigos únicos por edição.',
    },
    {
      code: 'areas_geometry_integrity',
      label: 'Integridade das áreas de interesse',
      status: geometryPasses(areas) ? 'pass' : 'fail',
      details: { ...areas },
      message:
        'Verifica geometrias MultiPolygon válidas no SRID 4674 e com área positiva.',
    },
    {
      code: 'spatial_indexes_present',
      label: 'Presença dos índices espaciais',
      status:
        indexes.municipalities_geom_gist && indexes.areas_of_interest_geom_gist
          ? 'pass'
          : 'fail',
      details: { ...indexes },
      message:
        'Verifica os índices GiST das tabelas de municípios e áreas de interesse.',
    },
    {
      code: 'lineage_count_consistency',
      label: 'Consistência das contagens de linhagem',
      status:
        lineage.missing_editions === 0 && lineage.mismatched_counts === 0
          ? 'pass'
          : 'fail',
      details: { ...lineage },
      message:
        'Compara as contagens municipais por UF e ano com as edições publicadas.',
    },
  ];
  const passedChecks = checks.filter(({ status }) => status === 'pass').length;
  return {
    status: passedChecks === checks.length ? 'healthy' : 'degraded',
    checkedAt,
    passedChecks,
    totalChecks: checks.length,
    checks,
  };
}

export async function runDataQualityChecks(
  queryable: Queryable,
): Promise<DataQualityResponse> {
  const {
    rows: [municipalities],
  } = await queryable.query<MunicipalityCounts>(municipalitiesQualitySql);
  const {
    rows: [areas],
  } = await queryable.query<GeometryCounts>(areasQualitySql);
  const {
    rows: [indexes],
  } = await queryable.query<SpatialIndexes>(spatialIndexesSql);
  const {
    rows: [lineage],
  } = await queryable.query<LineageCounts>(lineageConsistencySql);
  return buildDataQualityReport({
    municipalities,
    areas,
    indexes,
    lineage,
    checkedAt: new Date().toISOString(),
  });
}
