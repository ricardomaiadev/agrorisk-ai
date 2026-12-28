import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { extname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { ConfigModule, ConfigService } from '@nestjs/config';
import pg from 'pg';
import {
  databaseEnvFilePath,
  getDatabaseConnectionConfig,
} from '../src/database/database.config.ts';

const UF_IBGE_PREFIX = Object.freeze({
  AC: '12',
  AL: '27',
  AM: '13',
  AP: '16',
  BA: '29',
  CE: '23',
  DF: '53',
  ES: '32',
  GO: '52',
  MA: '21',
  MG: '31',
  MS: '50',
  MT: '51',
  PA: '15',
  PB: '25',
  PE: '26',
  PI: '22',
  PR: '41',
  RJ: '33',
  RN: '24',
  RO: '11',
  RR: '14',
  RS: '43',
  SC: '42',
  SE: '28',
  SP: '35',
  TO: '17',
});

const KNOWN_EXPECTED_COUNTS = Object.freeze({
  'RO:2025': 52,
});

const { values: options } = parseArgs({
  options: {
    state: { type: 'string' },
    year: { type: 'string' },
    input: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
  },
});

const stateAbbr = (
  options.state?.trim() ??
  (process.env.MUNICIPALITIES_STATE?.trim() || 'RO')
).toUpperCase();
const ufPrefix = UF_IBGE_PREFIX[stateAbbr];
if (!ufPrefix) {
  throw new Error(`Invalid Brazilian UF: ${stateAbbr}`);
}

const sourceYearRaw =
  options.year?.trim() ?? (process.env.MUNICIPALITIES_YEAR?.trim() || '2025');
const sourceYear = Number(sourceYearRaw);
if (!/^\d{4}$/u.test(sourceYearRaw) || sourceYear < 1900 || sourceYear > 2100) {
  throw new Error(`Invalid IBGE source year: ${sourceYearRaw}`);
}

const expectedCount = KNOWN_EXPECTED_COUNTS[`${stateAbbr}:${sourceYear}`];
const ibgePattern = new RegExp(`^${ufPrefix}[0-9]{5}$`, 'u');
const targetSrid = 4674;
const layerName = `${stateAbbr}_Municipios_${sourceYear}`;
const archiveName = `${layerName}.zip`;
const input = options.input;
const inputFormat = input === undefined ? '.zip' : extname(input).toLowerCase();
const sourceUrl =
  input === undefined
    ? `https://geoftp.ibge.gov.br/organizacao_do_territorio/malhas_territoriais/malhas_municipais/municipio_${sourceYear}/UFs/${stateAbbr}/${archiveName}`
    : `local:${resolve(input)}`;
const gdalImage = 'ghcr.io/osgeo/gdal:ubuntu-small-3.13.3';
const sourceFields = ['CD_MUN', 'NM_MUN', 'SIGLA_UF'];
const cacheDir = resolve(import.meta.dirname, '../../../.cache/municipalities');
const execute = promisify(execFile);
const dryRun = options['dry-run'];
const datasetKey = 'ibge_municipalities';
const sourceName = `IBGE — Malha Municipal (${stateAbbr} ${sourceYear})`;

async function runGdal(directory, command, args) {
  try {
    const { stdout } = await execute(
      'docker',
      [
        'run',
        '--rm',
        '--network=none',
        '--mount',
        `type=bind,source=${directory},target=/data,readonly`,
        gdalImage,
        command,
        ...args,
      ],
      { maxBuffer: 128 * 1024 * 1024 },
    );
    return JSON.parse(stdout);
  } catch {
    throw new Error(`GDAL ${command} failed`);
  }
}

async function prepareArchive(directory) {
  const archivePath = join(directory, archiveName);
  if (input !== undefined) {
    await copyFile(resolve(input), archivePath);
    return archivePath;
  }
  const response = await fetch(sourceUrl, {
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok || !response.body) {
    throw new Error(`IBGE download failed with HTTP ${response.status}`);
  }
  await pipeline(response.body, createWriteStream(archivePath));
  return archivePath;
}

async function readArchive(directory) {
  const dataset = `/vsizip//data/${archiveName}`;
  const { layers } = await runGdal(directory, 'ogrinfo', [
    '-ro',
    '-so',
    '-json',
    dataset,
    layerName,
  ]);
  const layer = layers?.find(({ name }) => name === layerName);
  const sourceCrs = layer?.geometryFields?.[0]?.coordinateSystem;
  if (
    !layer?.featureCount ||
    layer.featureCount < 1 ||
    (expectedCount !== undefined && layer.featureCount !== expectedCount) ||
    !sourceCrs?.wkt ||
    !sourceFields.every((name) =>
      layer.fields.some((field) => field.name === name),
    )
  ) {
    throw new Error('IBGE layer is missing its expected count, CRS, or fields');
  }
  const sourceCrsId = sourceCrs.projjson?.id;
  const sourceCrsLabel = sourceCrsId
    ? `${sourceCrsId.authority}:${sourceCrsId.code}`
    : sourceCrs.wkt.split('\n')[0];
  console.log(
    `Inspected ${layer.featureCount} features in ${sourceCrsLabel}; fields: ${sourceFields.join(', ')}.`,
  );

  const collection = await runGdal(directory, 'ogr2ogr', [
    '-f',
    'GeoJSON',
    '-t_srs',
    `EPSG:${targetSrid}`,
    '-dim',
    'XY',
    '-makevalid',
    '-nlt',
    'PROMOTE_TO_MULTI',
    '-lco',
    'RFC7946=NO',
    '-lco',
    'COORDINATE_PRECISION=15',
    '-select',
    sourceFields.join(','),
    '/vsistdout/',
    dataset,
    layerName,
  ]);

  return {
    collection,
    inputSrid: targetSrid,
    expectedFeatureCount: layer.featureCount,
  };
}

function readGeoJson(bytes) {
  const collection = JSON.parse(bytes.toString('utf8'));
  const crsName = collection?.crs?.properties?.name;
  let inputSrid = 4326;
  if (collection?.crs !== undefined) {
    if (collection.crs?.type !== 'name' || typeof crsName !== 'string') {
      throw new Error('Invalid GeoJSON CRS');
    }
    const match =
      /^(?:EPSG:|urn:ogc:def:crs:EPSG::|https?:\/\/www\.opengis\.net\/def\/crs\/EPSG\/0\/)(4326|4674)$/iu.exec(
        crsName,
      );
    if (match) {
      inputSrid = Number(match[1]);
    } else if (
      !/^(?:OGC:CRS84|urn:ogc:def:crs:OGC:1\.3:CRS84)$/iu.test(crsName)
    ) {
      throw new Error('Unsupported GeoJSON CRS');
    }
  }
  return {
    collection,
    inputSrid,
    expectedFeatureCount: collection?.features?.length,
  };
}

function validateFeatures({ collection, expectedFeatureCount }) {
  if (
    collection?.type !== 'FeatureCollection' ||
    !Array.isArray(collection.features)
  ) {
    throw new Error('Expected an IBGE GeoJSON FeatureCollection');
  }
  const municipalities = collection.features.map((feature) => {
    const { properties, geometry } = feature ?? {};
    const {
      CD_MUN: ibgeCode,
      NM_MUN: name,
      SIGLA_UF: abbreviation,
    } = properties ?? {};
    if (
      feature?.type !== 'Feature' ||
      typeof ibgeCode !== 'string' ||
      !ibgePattern.test(ibgeCode) ||
      typeof name !== 'string' ||
      !name.trim() ||
      name.includes('\0') ||
      abbreviation !== stateAbbr ||
      !['Polygon', 'MultiPolygon'].includes(geometry?.type) ||
      !Array.isArray(geometry.coordinates) ||
      !geometry.coordinates.length
    ) {
      throw new Error(
        'IBGE feature has invalid municipality fields or geometry',
      );
    }
    return {
      ibge_code: ibgeCode,
      name,
      state_abbr: abbreviation,
      geom: {
        type: 'MultiPolygon',
        coordinates:
          geometry.type === 'Polygon'
            ? [geometry.coordinates]
            : geometry.coordinates,
      },
    };
  });

  const count = expectedCount ?? expectedFeatureCount;
  if (
    municipalities.length === 0 ||
    municipalities.length !== count ||
    new Set(municipalities.map(({ ibge_code }) => ibge_code)).size !== count
  ) {
    throw new Error(`Expected ${count} unique municipalities for ${stateAbbr}`);
  }
  return municipalities;
}

async function recordRun(
  client,
  {
    editionId = null,
    errorMessage = null,
    startedAt,
    sourceChecksum,
    summary,
    featureCount = 0,
    rowsChanged = 0,
  },
) {
  await client.query(
    `INSERT INTO geo.dataset_runs (
       edition_id, dataset_key, scope_key, edition, pipeline_name, dry_run, status,
       rows_changed, validated_feature_count, source_checksum, validation_summary,
       error_message, started_at, finished_at
     ) VALUES ($1, $2, $3, $4, 'import_municipalities', $5, $6,
       $7, $8, $9, $10, $11, $12, clock_timestamp())`,
    [
      editionId,
      datasetKey,
      stateAbbr,
      String(sourceYear),
      dryRun,
      errorMessage ? 'failed' : 'succeeded',
      rowsChanged,
      featureCount,
      sourceChecksum,
      summary,
      errorMessage,
      startedAt,
    ],
  );
}

async function importMunicipalities() {
  const startedAt = new Date();
  await ConfigModule.forRoot({ envFilePath: databaseEnvFilePath });
  const client = new pg.Client(
    getDatabaseConnectionConfig(new ConfigService()),
  );

  let connected = false;
  let directory;
  let sourceChecksum = null;
  let summary = {};
  let errorMessage = 'PostgreSQL connection failed';

  try {
    await client.connect();
    connected = true;

    errorMessage = 'Municipality input could not be prepared or validated';
    if (!['.zip', '.geojson'].includes(inputFormat)) {
      errorMessage = 'Expected an input file with a .zip or .geojson extension';
      throw new Error(errorMessage);
    }
    if (inputFormat === '.geojson' && expectedCount === undefined && !dryRun) {
      errorMessage =
        'Publishing a local GeoJSON requires a known UF/year expected count';
      throw new Error(errorMessage);
    }
    let data;
    if (inputFormat === '.geojson') {
      const bytes = await readFile(resolve(input));
      sourceChecksum = createHash('sha256').update(bytes).digest('hex');
      data = readGeoJson(bytes);
    } else {
      await mkdir(cacheDir, { recursive: true });
      directory = await mkdtemp(join(cacheDir, 'run-'));
      const archivePath = await prepareArchive(directory);
      const hash = createHash('sha256');
      for await (const chunk of createReadStream(archivePath))
        hash.update(chunk);
      sourceChecksum = hash.digest('hex');
      data = await readArchive(directory);
    }
    const municipalities = validateFeatures(data);

    errorMessage = 'PostGIS municipality write or validation failed';
    await client.query('BEGIN');
    // Serialize imports for the same UF and edition, including dry runs.
    await client.query(
      'SELECT pg_advisory_xact_lock($1::integer, $2::integer)',
      [Number(ufPrefix), sourceYear],
    );

    const { rowCount } = await client.query(
      `INSERT INTO geo.municipalities AS target (ibge_code, name, state_abbr, source_year, geom)
       SELECT ibge_code, name, state_abbr, $2::smallint,
         ST_Transform(ST_SetSRID(ST_Force2D(ST_GeomFromGeoJSON(geom)), $3::integer), $4::integer)
       FROM jsonb_to_recordset($1::jsonb)
         AS source(ibge_code text, name text, state_abbr text, geom jsonb)
       ORDER BY ibge_code
       ON CONFLICT (ibge_code, source_year) DO UPDATE
       SET name = EXCLUDED.name, state_abbr = EXCLUDED.state_abbr, geom = EXCLUDED.geom
       WHERE (target.name, target.state_abbr, target.geom)
         IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.state_abbr, EXCLUDED.geom)`,
      [JSON.stringify(municipalities), sourceYear, data.inputSrid, targetSrid],
    );

    const {
      rows: [validation],
    } = await client.query(
      `SELECT count(*)::integer AS total,
         (count(*) - count(DISTINCT ibge_code))::integer AS duplicates,
         count(*) FILTER (WHERE ST_IsEmpty(geom))::integer AS empty_geometries,
         count(*) FILTER (WHERE NOT ST_IsValid(geom))::integer AS invalid_geometries,
         count(*) FILTER (WHERE ST_SRID(geom) <> $3)::integer AS wrong_srid,
         count(*) FILTER (WHERE ST_GeometryType(geom) <> 'ST_MultiPolygon')::integer AS wrong_type,
         count(*) FILTER (WHERE CASE WHEN ST_IsValid(geom)
           THEN ST_Area(ST_Transform(geom, 4326)::geography) <= 0 ELSE false
         END)::integer AS non_positive_area,
         EXISTS (
           SELECT 1 FROM pg_indexes
           WHERE schemaname = 'geo' AND tablename = 'municipalities'
             AND indexname = 'municipalities_geom_gist' AND indexdef ILIKE '%USING gist%'
         ) AS spatial_index_present
       FROM geo.municipalities WHERE state_abbr = $1 AND source_year = $2`,
      [stateAbbr, sourceYear, targetSrid],
    );

    const {
      total,
      spatial_index_present: spatialIndexPresent,
      ...issues
    } = validation;
    summary = {
      srid: targetSrid,
      featureCount: total,
      ...issues,
      spatialIndexPresent,
      inputKind:
        input === undefined ? 'ibge_download' : `local_${inputFormat.slice(1)}`,
    };
    if (
      total !== municipalities.length ||
      !spatialIndexPresent ||
      Object.values(issues).some((count) => count !== 0)
    ) {
      errorMessage = 'PostGIS municipality quality gates failed';
      throw new Error(errorMessage);
    }

    const audit = { startedAt, sourceChecksum, summary, featureCount: total };
    errorMessage = 'Municipality lineage or audit write failed';
    if (dryRun) {
      await client.query('ROLLBACK');
      await recordRun(client, {
        ...audit,
        summary: { ...summary, wouldChange: rowCount },
      });
    } else {
      const {
        rows: [edition],
      } = await client.query(
        `INSERT INTO geo.dataset_editions (
           dataset_key, scope_key, edition, access_mode, source_name, source_url,
           source_checksum, license, srid, validated_feature_count, status,
           validation_summary, published_at
         ) VALUES ($1, $2, $3, 'postgis_reference', $4, $5, $6,
           'Dados Abertos IBGE', $7, $8, 'published', $9, clock_timestamp())
         ON CONFLICT (dataset_key, scope_key, edition) DO UPDATE SET
           access_mode = EXCLUDED.access_mode, source_name = EXCLUDED.source_name,
           source_url = EXCLUDED.source_url, source_checksum = EXCLUDED.source_checksum,
           license = EXCLUDED.license, srid = EXCLUDED.srid,
           validated_feature_count = EXCLUDED.validated_feature_count,
           status = EXCLUDED.status, validation_summary = EXCLUDED.validation_summary,
           collected_at = clock_timestamp(),
           published_at = COALESCE(geo.dataset_editions.published_at, EXCLUDED.published_at),
           updated_at = clock_timestamp()
         RETURNING id`,
        [
          datasetKey,
          stateAbbr,
          String(sourceYear),
          sourceName,
          sourceUrl,
          sourceChecksum,
          targetSrid,
          total,
          summary,
        ],
      );
      await recordRun(client, {
        ...audit,
        editionId: edition.id,
        rowsChanged: rowCount,
      });
      await client.query('COMMIT');
    }
    return {
      dryRun,
      changed: dryRun ? 0 : rowCount,
      ...(dryRun && { wouldChange: rowCount }),
      sourceChecksum,
      ...validation,
    };
  } catch {
    if (connected) {
      await client.query('ROLLBACK').catch(() => {});
      await recordRun(client, {
        startedAt,
        sourceChecksum,
        summary,
        errorMessage,
      }).catch(() =>
        console.error('Could not record the failed municipality import.'),
      );
    }
    throw new Error(errorMessage);
  } finally {
    await client.end();
    if (directory) await rm(directory, { recursive: true, force: true });
  }
}

try {
  console.log(JSON.stringify(await importMunicipalities()));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
