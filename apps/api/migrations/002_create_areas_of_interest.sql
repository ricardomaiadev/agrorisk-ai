-- Up Migration
CREATE TABLE geo.areas_of_interest (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    origin varchar(16) NOT NULL,
    car_code text,
    source_name text,
    notes text,
    geom geometry(MultiPolygon, 4674) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT areas_of_interest_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
    CONSTRAINT areas_of_interest_origin_check CHECK (origin IN ('drawn', 'imported', 'car_official')),
    CONSTRAINT areas_of_interest_car_code_check CHECK (
        (origin <> 'car_official')
        OR (car_code IS NOT NULL AND char_length(btrim(car_code)) BETWEEN 1 AND 80)
    ),
    CONSTRAINT areas_of_interest_geom_check CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom))
);

CREATE INDEX areas_of_interest_geom_gist
    ON geo.areas_of_interest USING gist (geom);

CREATE INDEX areas_of_interest_origin_idx
    ON geo.areas_of_interest (origin);

CREATE UNIQUE INDEX areas_of_interest_car_code_unique_idx
    ON geo.areas_of_interest (car_code)
    WHERE car_code IS NOT NULL;

-- Down Migration
DROP TABLE geo.areas_of_interest;
