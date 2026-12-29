-- Up Migration
CREATE TABLE geo.risk_analyses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    area_id uuid REFERENCES geo.areas_of_interest(id) ON DELETE SET NULL,
    target_mode varchar(16) NOT NULL CHECK (target_mode IN ('area', 'geometry')),
    target_name text,
    target_origin varchar(16) CHECK (target_origin IS NULL OR target_origin IN ('drawn', 'imported', 'car_official')),
    target_car_code text,
    target_area_ha double precision NOT NULL CHECK (target_area_ha > 0),
    target_bbox double precision[] NOT NULL CHECK (array_length(target_bbox, 1) = 4 AND cardinality(target_bbox) = 4),
    target_geom geometry(MultiPolygon, 4674) NOT NULL CHECK (ST_IsValid(target_geom) AND NOT ST_IsEmpty(target_geom)),
    geometry_hash char(64) NOT NULL CHECK (geometry_hash ~ '^[0-9a-f]{64}$'),
    methodology_version varchar(16) NOT NULL,
    requested_layer_ids text[] NOT NULL CHECK (array_length(requested_layer_ids, 1) >= 1 AND cardinality(requested_layer_ids) >= 1),
    score integer CHECK (score IS NULL OR (score BETWEEN 0 AND 100)),
    severity varchar(16) NOT NULL CHECK (severity IN ('none', 'low', 'medium', 'high', 'critical', 'inconclusive')),
    completeness varchar(16) NOT NULL CHECK (completeness IN ('complete', 'partial', 'insufficient')),
    evaluated_layer_count integer NOT NULL CHECK (evaluated_layer_count >= 0),
    requested_layer_count integer NOT NULL CHECK (requested_layer_count >= 1),
    layers_with_overlaps integer NOT NULL CHECK (layers_with_overlaps >= 0),
    total_evidence_count integer NOT NULL CHECK (total_evidence_count >= 0),
    total_affected_area_ha double precision NOT NULL CHECK (total_affected_area_ha >= 0),
    total_affected_pct double precision NOT NULL CHECK (total_affected_pct >= 0 AND total_affected_pct <= 100.01),
    headline text NOT NULL,
    confidence_note text,
    score_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb,
    layers_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
    evidences_snapshot jsonb NOT NULL DEFAULT '{"type":"FeatureCollection","features":[]}'::jsonb,
    dataset_editions_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
    analyzed_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX risk_analyses_target_geom_gist ON geo.risk_analyses USING gist (target_geom);
CREATE INDEX risk_analyses_area_analyzed_idx ON geo.risk_analyses (area_id, analyzed_at DESC) WHERE area_id IS NOT NULL;
CREATE INDEX risk_analyses_analyzed_idx ON geo.risk_analyses (analyzed_at DESC);
CREATE INDEX risk_analyses_severity_idx ON geo.risk_analyses (severity, analyzed_at DESC);

-- Down Migration
DROP TABLE geo.risk_analyses;
