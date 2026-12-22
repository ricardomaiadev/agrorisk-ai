-- Up Migration
CREATE SCHEMA geo;

CREATE TABLE geo.municipalities (
    ibge_code varchar(7) NOT NULL,
    name text NOT NULL,
    state_abbr char(2) NOT NULL,
    source_year smallint NOT NULL,
    geom geometry(MultiPolygon, 4674) NOT NULL,
    CONSTRAINT municipalities_ibge_code_check CHECK (ibge_code ~ '^[0-9]{7}$'),
    CONSTRAINT municipalities_pkey PRIMARY KEY (ibge_code, source_year)
);

CREATE INDEX municipalities_geom_gist
    ON geo.municipalities USING gist (geom);

-- Down Migration
DROP TABLE geo.municipalities;
DROP SCHEMA geo;
