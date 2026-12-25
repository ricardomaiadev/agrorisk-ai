import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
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

function readOption(flagName, envName, fallback) {
  const prefix = `--${flagName}=`;
  const cliArg = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  if (cliArg) return cliArg.slice(prefix.length).trim();
  const envValue = process.env[envName];
  if (typeof envValue === 'string' && envValue.trim()) return envValue.trim();
  return fallback;
}

const stateAbbr = readOption(
  'state',
  'MUNICIPALITIES_STATE',
  'RO',
).toUpperCase();
const ufPrefix = UF_IBGE_PREFIX[stateAbbr];
if (!ufPrefix) {
  throw new Error(`Invalid Brazilian UF: ${stateAbbr}`);
}

const sourceYearRaw = readOption('year', 'MUNICIPALITIES_YEAR', '2025');
const sourceYear = Number(sourceYearRaw);
if (!/^\d{4}$/u.test(sourceYearRaw) || sourceYear < 1900 || sourceYear > 2100) {
  throw new Error(`Invalid IBGE source year: ${sourceYearRaw}`);
}

const expectedCount = KNOWN_EXPECTED_COUNTS[`${stateAbbr}:${sourceYear}`];
const ibgePattern = new RegExp(`^${ufPrefix}[0-9]{5}$`, 'u');
const targetSrid = 4674;
const layerName = `${stateAbbr}_Municipios_${sourceYear}`;
const archiveName = `${layerName}.zip`;
const sourceUrl = `https://geoftp.ibge.gov.br/organizacao_do_territorio/malhas_territoriais/malhas_municipais/municipio_${sourceYear}/UFs/${stateAbbr}/${archiveName}`;
const gdalImage = 'ghcr.io/osgeo/gdal:ubuntu-small-3.13.3';
const sourceFields = ['CD_MUN', 'NM_MUN', 'SIGLA_UF'];
const cacheDir = resolve(import.meta.dirname, '../../../.cache/municipalities');
const execute = promisify(execFile);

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
  } catch (error) {
    const details = error.stderr?.trim() || error.message;
    throw new Error(`GDAL ${command} failed: ${details}`);
  }
}

async function getMunicipalities(directory) {
  const response = await fetch(sourceUrl, {
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok || !response.body) {
    throw new Error(`IBGE download failed with HTTP ${response.status}`);
  }
  await pipeline(
    response.body,
    createWriteStream(join(directory, archiveName)),
  );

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

  const { features } = await runGdal(directory, 'ogr2ogr', [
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

  const municipalities = features.map(({ properties, geometry }) => {
    const {
      CD_MUN: ibgeCode,
      NM_MUN: name,
      SIGLA_UF: abbreviation,
    } = properties;
    if (
      typeof ibgeCode !== 'string' ||
      !ibgePattern.test(ibgeCode) ||
      typeof name !== 'string' ||
      !name.trim() ||
      abbreviation !== stateAbbr ||
      geometry?.type !== 'MultiPolygon' ||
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
      geom: geometry,
    };
  });

  const expectedFeatureCount = expectedCount ?? layer.featureCount;
  if (
    municipalities.length !== expectedFeatureCount ||
    new Set(municipalities.map(({ ibge_code }) => ibge_code)).size !==
      expectedFeatureCount
  ) {
    throw new Error(
      `Expected ${expectedFeatureCount} unique municipalities for ${stateAbbr}`,
    );
  }
  return municipalities;
}

async function importMunicipalities(municipalities) {
  await ConfigModule.forRoot({ envFilePath: databaseEnvFilePath });
  const client = new pg.Client(
    getDatabaseConnectionConfig(new ConfigService()),
  );

  try {
    await client.connect();
    await client.query('BEGIN');

    const { rowCount } = await client.query(
      `INSERT INTO geo.municipalities AS target (ibge_code, name, state_abbr, source_year, geom)
       SELECT ibge_code, name, state_abbr, $2::smallint,
         ST_SetSRID(ST_GeomFromGeoJSON(geom), $3::integer)
       FROM jsonb_to_recordset($1::jsonb)
         AS source(ibge_code text, name text, state_abbr text, geom jsonb)
       ORDER BY ibge_code
       ON CONFLICT (ibge_code, source_year) DO UPDATE
       SET name = EXCLUDED.name, state_abbr = EXCLUDED.state_abbr, geom = EXCLUDED.geom
       WHERE (target.name, target.state_abbr, target.geom)
         IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.state_abbr, EXCLUDED.geom)`,
      [JSON.stringify(municipalities), sourceYear, targetSrid],
    );

    const {
      rows: [validation],
    } = await client.query(
      `SELECT count(*)::integer AS total,
         (count(*) - count(DISTINCT ibge_code))::integer AS duplicates,
         count(*) FILTER (WHERE ST_IsEmpty(geom))::integer AS empty_geometries,
         count(*) FILTER (WHERE NOT ST_IsValid(geom))::integer AS invalid_geometries,
         count(*) FILTER (WHERE ST_SRID(geom) <> $3)::integer AS wrong_srid,
         count(*) FILTER (WHERE ST_GeometryType(geom) <> 'ST_MultiPolygon')::integer AS wrong_type
       FROM geo.municipalities WHERE state_abbr = $1 AND source_year = $2`,
      [stateAbbr, sourceYear, targetSrid],
    );

    const { total, ...issues } = validation;
    if (
      total !== municipalities.length ||
      Object.values(issues).some((count) => count !== 0)
    ) {
      throw new Error(
        `PostGIS validation failed: ${JSON.stringify(validation)}`,
      );
    }

    await client.query('COMMIT');
    return { changed: rowCount, ...validation };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (typeof error.code === 'string') {
      throw new Error(`PostgreSQL import failed (${error.code})`);
    }
    throw error;
  } finally {
    await client.end();
  }
}

await mkdir(cacheDir, { recursive: true });
const directory = await mkdtemp(join(cacheDir, 'run-'));
try {
  console.log(
    `IBGE municipal boundaries, ${stateAbbr}, edition ${sourceYear}: ${sourceUrl}`,
  );
  const municipalities = await getMunicipalities(directory);
  console.log(JSON.stringify(await importMunicipalities(municipalities)));
} finally {
  await rm(directory, { recursive: true, force: true });
}
