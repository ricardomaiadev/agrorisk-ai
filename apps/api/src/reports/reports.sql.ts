const editionColumns = `
  id, dataset_key AS "datasetKey", scope_key AS "scopeKey", edition,
  access_mode AS "accessMode", source_name AS "sourceName",
  source_url AS "sourceUrl", source_checksum AS "sourceChecksum", status,
  validated_feature_count AS "validatedFeatureCount",
  collected_at AS "collectedAt", published_at AS "publishedAt", updated_at AS "updatedAt"
`;

export const reportDatasetEditionsSql = `
  WITH municipality_scopes AS (
    SELECT DISTINCT TRIM(m.state_abbr) AS scope_key, m.source_year::text AS edition
    FROM geo.municipalities AS m
    WHERE ST_Intersects(m.geom, ST_SetSRID(ST_GeomFromGeoJSON($1::text), 4674))
  ),
  wfs_editions AS (
    SELECT DISTINCT ON (dataset_key) ${editionColumns}
    FROM geo.dataset_editions
    WHERE dataset_key = ANY($2::text[])
      AND access_mode = 'wfs_on_demand'
      AND status = 'verified'
    ORDER BY dataset_key, updated_at DESC, collected_at DESC, id DESC
  )
  SELECT ${editionColumns}
  FROM geo.dataset_editions
  WHERE dataset_key = 'ibge_municipalities' AND access_mode = 'postgis_reference'
    AND status = 'published'
    AND (scope_key, edition) IN (SELECT scope_key, edition FROM municipality_scopes)
  UNION ALL
  SELECT * FROM wfs_editions
  ORDER BY "datasetKey", "scopeKey", "updatedAt" DESC, "collectedAt" DESC, id DESC
`;

const summaryColumns = `
  id, created_at, analyzed_at, methodology_version, geometry_hash, requested_layer_ids,
  target_mode, area_id, target_name, target_origin, target_car_code, target_area_ha, target_bbox,
  score, severity, completeness, evaluated_layer_count, requested_layer_count, layers_with_overlaps,
  total_evidence_count, total_affected_area_ha, total_affected_pct, headline, confidence_note
`;
const detailColumns = `
  ${summaryColumns}, score_breakdown, layers_snapshot, evidences_snapshot, dataset_editions_snapshot
`;
const historyOrder = 'analyzed_at DESC, created_at DESC, id DESC';

export const insertRiskAnalysisSql = `
  INSERT INTO geo.risk_analyses (
    area_id, target_mode, target_name, target_origin, target_car_code, target_area_ha, target_bbox,
    target_geom, geometry_hash, methodology_version, requested_layer_ids, score, severity, completeness,
    evaluated_layer_count, requested_layer_count, layers_with_overlaps, total_evidence_count,
    total_affected_area_ha, total_affected_pct, headline, confidence_note, score_breakdown,
    layers_snapshot, evidences_snapshot, dataset_editions_snapshot, analyzed_at
  ) VALUES (
    (SELECT id FROM geo.areas_of_interest WHERE id = $1::uuid FOR KEY SHARE),
    $2, $3, $4, $5, $6, $7, ST_SetSRID(ST_GeomFromGeoJSON($8::text), 4674),
    $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22,
    $23::jsonb, $24::jsonb, $25::jsonb, $26::jsonb, $27::timestamptz
  )
  RETURNING ${detailColumns}
`;

export const findRiskAnalysesSql = `
  SELECT ${detailColumns}
  FROM geo.risk_analyses
  WHERE id = ANY($1::uuid[])
`;

export const listRiskAnalysesSql = `
  WITH filtered AS NOT MATERIALIZED (
    SELECT ${summaryColumns}, jsonb_array_length(dataset_editions_snapshot) AS dataset_edition_count
    FROM geo.risk_analyses
    WHERE ($1::uuid IS NULL OR area_id = $1)
      AND ($2::text IS NULL OR severity = $2)
      AND ($3::text IS NULL OR completeness = $3)
      AND ($4::timestamptz IS NULL OR analyzed_at >= $4)
      AND ($5::timestamptz IS NULL OR analyzed_at <= $5)
  ),
  page AS (
    SELECT * FROM filtered
    ORDER BY ${historyOrder}
    LIMIT $6::integer OFFSET $7::integer
  )
  SELECT (SELECT count(*)::text FROM filtered) AS total_count,
    COALESCE(jsonb_agg(to_jsonb(page) ORDER BY ${historyOrder}), '[]'::jsonb) AS items
  FROM page
`;

export const deleteRiskAnalysisSql = `
  DELETE FROM geo.risk_analyses WHERE id = $1::uuid RETURNING id
`;
