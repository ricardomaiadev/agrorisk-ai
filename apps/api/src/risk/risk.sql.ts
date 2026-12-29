export const riskTargetFromAreaSql = `
  SELECT id, name, origin, car_code,
    ROUND((ST_Area(geom_4326::geography) / 10000.0)::numeric, 4)::double precision AS area_ha,
    ARRAY[ST_XMin(geom_4326), ST_YMin(geom_4326),
          ST_XMax(geom_4326), ST_YMax(geom_4326)] AS bbox,
    ST_AsGeoJSON(geom, 15, 0) AS geom_4674_json
  FROM (
    SELECT id, name, origin, car_code, geom, ST_Transform(geom, 4326) AS geom_4326
    FROM geo.areas_of_interest
    WHERE id = $1::uuid
  ) AS area
`;

export const riskTargetFromGeometrySql = `
  WITH target_geometry AS MATERIALIZED (
    SELECT ST_Multi(ST_Transform(
      ST_SetSRID(ST_Force2D(ST_GeomFromGeoJSON($1::text)), 4326), 4674
    )) AS geom_4674
  ),
  valid_target AS MATERIALIZED (
    SELECT geom_4674, ST_Transform(geom_4674, 4326) AS geom_4326
    FROM target_geometry
    WHERE NOT ST_IsEmpty(geom_4674)
      AND ST_GeometryType(geom_4674) = 'ST_MultiPolygon'
      AND ST_IsValid(geom_4674)
  ),
  target_metrics AS MATERIALIZED (
    SELECT *, ST_Area(geom_4326::geography) AS area_m2
    FROM valid_target
  )
  SELECT ROUND((area_m2 / 10000.0)::numeric, 4)::double precision AS area_ha,
    ARRAY[ST_XMin(geom_4326), ST_YMin(geom_4326),
          ST_XMax(geom_4326), ST_YMax(geom_4326)] AS bbox,
    ST_AsGeoJSON(geom_4674, 15, 0) AS geom_4674_json
  FROM target_metrics
  WHERE area_m2 > 0
`;

export const riskIntersectionsSql = `
  WITH aoi_geometry AS MATERIALIZED (
    SELECT geom_4674, ST_Area(ST_Transform(geom_4674, 4326)::geography) AS aoi_m2
    FROM (SELECT ST_SetSRID(ST_GeomFromGeoJSON($1::text), 4674) AS geom_4674) AS snapshot
  ),
  normalized_features AS MATERIALIZED (
    SELECT raw.layer_id, raw.idx, ST_Multi(ST_CollectionExtract(ST_MakeValid(
      ST_Transform(ST_SetSRID(ST_Force2D(ST_GeomFromGeoJSON(raw.geometry)), 4326), 4674)
    ), 3)) AS geom_4674
    FROM jsonb_to_recordset($2::jsonb) AS raw(layer_id text, idx integer, geometry text)
  ),
  feature_metrics AS MATERIALIZED (
    SELECT *, ST_Area(ST_Transform(geom_4674, 4326)::geography) AS feature_m2
    FROM normalized_features
    WHERE NOT ST_IsEmpty(geom_4674)
  ),
  valid_features AS MATERIALIZED (
    SELECT * FROM feature_metrics WHERE feature_m2 > 0
  ),
  clipped_features AS MATERIALIZED (
    SELECT valid.layer_id, valid.idx, valid.feature_m2, aoi.aoi_m2,
      ST_Multi(ST_CollectionExtract(ST_Intersection(aoi.geom_4674, valid.geom_4674), 3)) AS clipped_geom
    FROM valid_features AS valid
    JOIN aoi_geometry AS aoi ON ST_Intersects(aoi.geom_4674, valid.geom_4674)
  ),
  projected_clips AS MATERIALIZED (
    SELECT *, ST_Transform(clipped_geom, 4326) AS clipped_4326
    FROM clipped_features
    WHERE NOT ST_IsEmpty(clipped_geom)
  ),
  intersection_metrics AS MATERIALIZED (
    SELECT *, ST_Area(clipped_4326::geography) AS inter_m2
    FROM projected_clips
  ),
  reduced_features AS MATERIALIZED (
    SELECT *,
      ST_Multi(ST_CollectionExtract(ST_ReducePrecision(clipped_4326, 1e-6), 3)) AS reduced_geom_6
    FROM intersection_metrics
    WHERE inter_m2 > 0
  ),
  serialized_features AS MATERIALIZED (
    SELECT *,
      CASE
        WHEN NOT ST_IsEmpty(reduced_geom_6)
          AND ST_NumGeometries(reduced_geom_6) >= ST_NumGeometries(clipped_4326)
          THEN ST_AsGeoJSON(ST_ForcePolygonCCW(reduced_geom_6), 6, 0)
        ELSE (
          SELECT CASE
            WHEN NOT ST_IsEmpty(fallback_geom)
              THEN ST_AsGeoJSON(ST_ForcePolygonCCW(fallback_geom), 9, 0)
          END
          FROM (
            SELECT ST_Multi(ST_CollectionExtract(ST_ReducePrecision(clipped_4326, 1e-9), 3)) AS fallback_geom
          ) AS retry
        )
      END AS output_geom
    FROM reduced_features
  ),
  delivered_features AS MATERIALIZED (
    SELECT layer_id, idx, feature_m2, aoi_m2, inter_m2, clipped_geom, output_geom,
      ST_GeomFromGeoJSON(output_geom) AS delivered_geom
    FROM serialized_features
    WHERE output_geom IS NOT NULL
  ),
  valid_delivered AS MATERIALIZED (
    SELECT * FROM delivered_features
    WHERE NOT ST_IsEmpty(delivered_geom)
      AND ST_Area(delivered_geom::geography) > 0
  ),
  invalid_deliveries AS (
    SELECT reduced.layer_id, COUNT(*)::integer AS lost_count
    FROM reduced_features AS reduced
    LEFT JOIN valid_delivered AS delivered USING (layer_id, idx)
    WHERE delivered.idx IS NULL
    GROUP BY reduced.layer_id
  ),
  layer_validity AS (
    SELECT normalized.layer_id,
      COUNT(valid.idx)::integer - COALESCE(lost.lost_count, 0) AS valid_count
    FROM normalized_features AS normalized
    LEFT JOIN valid_features AS valid USING (layer_id, idx)
    LEFT JOIN invalid_deliveries AS lost USING (layer_id)
    GROUP BY normalized.layer_id, lost.lost_count
  ),
  layer_unions AS MATERIALIZED (
    SELECT layer_id,
      ST_CollectionExtract(ST_Union(clipped_geom), 3) AS layer_union_geom
    FROM valid_delivered
    GROUP BY layer_id
  ),
  layer_union_areas AS (
    SELECT layer_id,
      ST_Area(ST_Transform(layer_union_geom, 4326)::geography) AS union_m2
    FROM layer_unions
  ),
  total_union AS (
    SELECT COALESCE(
      ST_Area(ST_Transform(ST_CollectionExtract(ST_Union(layer_union_geom), 3), 4326)::geography), 0
    ) AS union_m2
    FROM layer_unions
  )
  SELECT total.union_m2 / 10000.0 AS total_affected_area_ha,
    LEAST(100, GREATEST(0, total.union_m2 / NULLIF(aoi.aoi_m2, 0) * 100)) AS total_affected_pct,
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'layer_id', validity.layer_id,
        'valid_count', validity.valid_count,
        'overlap_area_ha', COALESCE(unions.union_m2, 0) / 10000.0,
        'overlap_pct', LEAST(100, GREATEST(0, COALESCE(unions.union_m2, 0) / NULLIF(aoi.aoi_m2, 0) * 100))
      ) ORDER BY validity.layer_id)
      FROM layer_validity AS validity
      LEFT JOIN layer_union_areas AS unions USING (layer_id)
    ), '[]'::jsonb) AS layer_stats,
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'layer_id', layer_id,
        'idx', idx,
        'output_geom', output_geom::jsonb,
        'bbox', ARRAY[ST_XMin(delivered_geom), ST_YMin(delivered_geom),
                      ST_XMax(delivered_geom), ST_YMax(delivered_geom)],
        'feature_area_ha', feature_m2 / 10000.0,
        'overlap_area_ha', inter_m2 / 10000.0,
        'overlap_pct', LEAST(100, GREATEST(0, inter_m2 / NULLIF(aoi_m2, 0) * 100))
      ) ORDER BY layer_id, idx)
      FROM valid_delivered
    ), '[]'::jsonb) AS evidences
  FROM total_union AS total CROSS JOIN aoi_geometry AS aoi
`;
