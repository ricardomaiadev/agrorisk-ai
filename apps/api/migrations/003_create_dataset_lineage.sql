-- Up Migration
CREATE TABLE geo.dataset_editions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    dataset_key varchar(64) NOT NULL,
    scope_key varchar(32) NOT NULL,
    edition varchar(32) NOT NULL,
    access_mode varchar(24) NOT NULL CHECK (access_mode IN ('postgis_reference', 'wfs_on_demand')),
    source_name text NOT NULL,
    source_url text NOT NULL,
    source_checksum char(64) CHECK (source_checksum IS NULL OR source_checksum ~ '^[0-9a-f]{64}$'),
    license text,
    srid integer NOT NULL CHECK (srid > 0),
    validated_feature_count integer NOT NULL DEFAULT 0 CHECK (validated_feature_count >= 0),
    status varchar(16) NOT NULL CHECK (status IN ('published', 'verified', 'failed')),
    validation_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
    collected_at timestamptz NOT NULL DEFAULT now(),
    published_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT dataset_editions_unique UNIQUE (dataset_key, scope_key, edition)
);

CREATE TABLE geo.dataset_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    edition_id uuid REFERENCES geo.dataset_editions(id) ON DELETE SET NULL,
    dataset_key varchar(64) NOT NULL,
    scope_key varchar(32) NOT NULL,
    edition varchar(32) NOT NULL,
    pipeline_name varchar(64) NOT NULL,
    dry_run boolean NOT NULL DEFAULT false,
    status varchar(16) NOT NULL CHECK (status IN ('succeeded', 'failed')),
    rows_changed integer NOT NULL DEFAULT 0 CHECK (rows_changed >= 0),
    validated_feature_count integer NOT NULL DEFAULT 0 CHECK (validated_feature_count >= 0),
    source_checksum char(64) CHECK (source_checksum IS NULL OR source_checksum ~ '^[0-9a-f]{64}$'),
    validation_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
    error_message text,
    started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz
);

CREATE INDEX dataset_editions_lookup_idx
    ON geo.dataset_editions (dataset_key, scope_key, updated_at DESC);

CREATE INDEX dataset_runs_started_idx
    ON geo.dataset_runs (started_at DESC);

CREATE INDEX dataset_runs_dataset_idx
    ON geo.dataset_runs (dataset_key, started_at DESC);

INSERT INTO geo.dataset_editions (
    dataset_key, scope_key, edition, access_mode, source_name, source_url,
    license, srid, validated_feature_count, status, validation_summary,
    collected_at, published_at, updated_at
)
SELECT
    'ibge_municipalities',
    TRIM(state_abbr),
    source_year::text,
    'postgis_reference',
    'IBGE — Malha Municipal (' || TRIM(state_abbr) || ' ' || source_year::text || ')',
    'https://geoftp.ibge.gov.br/organizacao_do_territorio/malhas_territoriais/malhas_municipais/municipio_' || source_year::text || '/UFs/' || TRIM(state_abbr) || '/' || TRIM(state_abbr) || '_Municipios_' || source_year::text || '.zip',
    'Dados Abertos IBGE',
    4674,
    COUNT(*)::integer,
    'published',
    jsonb_build_object('backfilled', true, 'srid', 4674, 'featureCount', COUNT(*)::integer),
    now(),
    now(),
    now()
FROM geo.municipalities
GROUP BY TRIM(state_abbr), source_year
ON CONFLICT (dataset_key, scope_key, edition) DO NOTHING;

-- Down Migration
DROP TABLE geo.dataset_runs;
DROP TABLE geo.dataset_editions;
