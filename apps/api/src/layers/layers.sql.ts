export const areaBboxSql = `
  SELECT id, ARRAY[
    ST_XMin(geom_4326), ST_YMin(geom_4326),
    ST_XMax(geom_4326), ST_YMax(geom_4326)
  ] AS bbox,
  ST_AsGeoJSON(geom, 15, 0) AS geom_4674_json
  FROM (
    SELECT id, geom, ST_Transform(geom, 4326) AS geom_4326
    FROM geo.areas_of_interest
    WHERE id = $1::uuid
  ) AS area
`;

export function layerFeaturesSql(withArea: boolean): string {
  const areaCtes = withArea
    ? `
    aoi_geometry AS MATERIALIZED (
      SELECT geom_4674 AS geom,
        ST_Area(ST_Transform(geom_4674, 4326)::geography) AS aoi_m2
      FROM (
        SELECT ST_SetSRID(ST_GeomFromGeoJSON($2::text), 4674) AS geom_4674
      ) AS snapshot
    ),
    aoi_intersections AS MATERIALIZED (
      SELECT valid.*, a.aoi_m2,
        ST_CollectionExtract(ST_Intersection(a.geom, valid.geom_4674), 3) AS clipped_geom
      FROM valid_features AS valid
      JOIN aoi_geometry AS a ON ST_Intersects(a.geom, valid.geom_4674)
    ),
    intersection_metrics AS MATERIALIZED (
      SELECT *, ST_Area(ST_Transform(clipped_geom, 4326)::geography) AS inter_m2
      FROM aoi_intersections
      WHERE NOT ST_IsEmpty(clipped_geom)
    ),
    selected_features AS (
      SELECT *,
        ROUND((inter_m2 / 10000.0)::numeric, 4)::double precision AS overlap_area_ha,
        LEAST(100, ROUND((inter_m2 / NULLIF(aoi_m2, 0) * 100)::numeric, 2))::double precision AS overlap_pct
      FROM intersection_metrics
      WHERE inter_m2 > 0
    ),`
    : `
    selected_features AS (
      SELECT *, NULL::double precision AS overlap_area_ha, NULL::double precision AS overlap_pct
      FROM valid_features
    ),`;

  return `
    WITH normalized_features AS MATERIALIZED (
      SELECT raw.idx, ST_Multi(ST_CollectionExtract(ST_MakeValid(
        ST_Transform(ST_SetSRID(ST_Force2D(ST_GeomFromGeoJSON(raw.geometry)), 4326), 4674)
      ), 3)) AS geom_4674
      FROM jsonb_to_recordset($1::jsonb) AS raw(idx integer, geometry text)
    ),
    features_4326 AS MATERIALIZED (
      SELECT *, ST_Transform(geom_4674, 4326) AS geom_4326
      FROM normalized_features
      WHERE NOT ST_IsEmpty(geom_4674)
    ),
    valid_features AS MATERIALIZED (
      SELECT features_4326.*, area.feature_m2
      FROM features_4326
      CROSS JOIN LATERAL (SELECT ST_Area(geom_4326::geography) AS feature_m2) AS area
      WHERE area.feature_m2 > 0
    ),
    ${areaCtes}
    reduced_features AS MATERIALIZED (
      SELECT *,
        ST_Multi(ST_CollectionExtract(ST_ReducePrecision(geom_4326, 1e-6), 3)) AS reduced_geom_6
      FROM selected_features
    ),
    serialized_features AS MATERIALIZED (
      SELECT idx, feature_m2, overlap_area_ha, overlap_pct,
        CASE
          WHEN NOT ST_IsEmpty(reduced_geom_6)
            THEN ST_AsGeoJSON(ST_ForcePolygonCCW(reduced_geom_6), 6, 0)
          ELSE (
            SELECT CASE
              WHEN NOT ST_IsEmpty(fallback_geom)
                THEN ST_AsGeoJSON(ST_ForcePolygonCCW(fallback_geom), 9, 0)
              ELSE NULL
            END
            FROM (
              SELECT ST_Multi(ST_CollectionExtract(ST_ReducePrecision(geom_4326, 1e-9), 3)) AS fallback_geom
            ) AS retry
          )
        END AS output_geom
      FROM reduced_features
    ),
    delivered_features AS MATERIALIZED (
      SELECT idx, output_geom, feature_m2, overlap_area_ha, overlap_pct,
        ST_GeomFromGeoJSON(output_geom) AS delivered_geom
      FROM serialized_features
      WHERE output_geom IS NOT NULL
    ),
    valid_delivered AS (
      SELECT *
      FROM delivered_features
      WHERE NOT ST_IsEmpty(delivered_geom)
        AND ST_Area(delivered_geom::geography) > 0
    ),
    validity AS (
      SELECT
        (SELECT COUNT(*)::integer FROM valid_features) AS valid_count,
        (SELECT COUNT(*)::integer FROM selected_features) AS selected_count,
        (SELECT COUNT(*)::integer FROM valid_delivered) AS delivered_count
    )
    SELECT idx, output_geom::json AS output_geom,
      (valid_count - (selected_count - delivered_count))::integer AS valid_count,
      ARRAY[ST_XMin(delivered_geom), ST_YMin(delivered_geom),
            ST_XMax(delivered_geom), ST_YMax(delivered_geom)] AS bbox,
      ROUND((feature_m2 / 10000.0)::numeric, 4)::double precision AS feature_area_ha,
      overlap_area_ha, overlap_pct
    FROM validity
    LEFT JOIN valid_delivered ON true
    ORDER BY idx
  `;
}
