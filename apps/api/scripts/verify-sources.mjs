import { parseArgs } from 'node:util';
import { ConfigModule, ConfigService } from '@nestjs/config';
import pg from 'pg';
import {
  databaseEnvFilePath,
  getDatabaseConnectionConfig,
} from '../src/database/database.config.ts';
import { layerCatalog } from '../src/layers/layers.catalog.ts';

const sampleBbox = '-64.5,-11.5,-62.0,-9.5';
const [sampleMinLng, sampleMinLat, sampleMaxLng, sampleMaxLat] = sampleBbox
  .split(',')
  .map(Number);
const coordinateDepths = new Map([
  ['Point', 0],
  ['MultiPoint', 1],
  ['LineString', 1],
  ['MultiLineString', 2],
  ['Polygon', 2],
  ['MultiPolygon', 3],
]);

async function fetchCapabilitiesXml(layer) {
  const url = new URL(layer.serviceUrl);
  url.searchParams.set('service', 'WFS');
  url.searchParams.set('version', '2.0.0');
  url.searchParams.set('request', 'GetCapabilities');
  const response = await fetch(url, {
    headers: { Accept: 'application/xml, text/xml' },
    signal: AbortSignal.timeout(layer.timeoutMs),
  });
  const contentType = response.headers
    .get('content-type')
    ?.split(';')[0]
    .trim()
    .toLowerCase();
  if (
    response.status !== 200 ||
    (contentType !== 'application/xml' && contentType !== 'text/xml')
  ) {
    await response.body?.cancel().catch(() => {});
    throw new Error('Unexpected GetCapabilities status or content type');
  }
  return response.text();
}

async function fetchWfsJson(layer, request, params = {}) {
  const url = new URL(layer.serviceUrl);
  for (const [key, value] of Object.entries({
    service: 'WFS',
    version: '2.0.0',
    request,
    outputFormat: 'application/json',
    ...params,
  })) {
    url.searchParams.set(key, value);
  }
  const response = await fetch(url, {
    headers: { Accept: 'application/json, application/geo+json' },
    signal: AbortSignal.timeout(layer.timeoutMs),
  });
  const contentType = response.headers
    .get('content-type')
    ?.split(';')[0]
    .trim()
    .toLowerCase();
  const geoJson =
    request === 'GetFeature' && contentType === 'application/geo+json';
  if (
    response.status !== 200 ||
    (contentType !== 'application/json' && !geoJson)
  ) {
    await response.body?.cancel().catch(() => {});
    throw new Error('Unexpected WFS status or content type');
  }
  return response.json();
}

function inspectGeometry(geometry, extent) {
  if (geometry?.type === 'GeometryCollection') {
    return (
      Array.isArray(geometry.geometries) &&
      geometry.geometries.length > 0 &&
      geometry.geometries.every((item) => inspectGeometry(item, extent))
    );
  }
  const depth = coordinateDepths.get(geometry?.type);
  if (depth === undefined) return false;

  function inspectCoordinates(coordinates, remainingDepth) {
    if (!Array.isArray(coordinates) || coordinates.length === 0) return false;
    if (
      (geometry.type === 'Polygon' && remainingDepth === 1) ||
      (geometry.type === 'MultiPolygon' && remainingDepth === 1)
    ) {
      if (coordinates.length < 4) return false;
      const first = coordinates[0];
      const last = coordinates[coordinates.length - 1];
      if (
        !Array.isArray(first) ||
        !Array.isArray(last) ||
        first[0] !== last[0] ||
        first[1] !== last[1]
      ) {
        return false;
      }
    }
    if (remainingDepth > 0) {
      return coordinates.every((part) =>
        inspectCoordinates(part, remainingDepth - 1),
      );
    }

    const [lng, lat] = coordinates;
    if (
      coordinates.length < 2 ||
      !coordinates.every(Number.isFinite) ||
      Math.abs(lng) > 180 ||
      Math.abs(lat) > 90
    )
      return false;
    extent[0] = Math.min(extent[0], lng);
    extent[1] = Math.min(extent[1], lat);
    extent[2] = Math.max(extent[2], lng);
    extent[3] = Math.max(extent[3], lat);
    return true;
  }

  return inspectCoordinates(geometry.coordinates, depth);
}

function validateSample(sample, layer, summary) {
  if (
    sample?.type !== 'FeatureCollection' ||
    !Array.isArray(sample.features) ||
    sample.features.length > 1
  ) {
    return 'GetFeature did not return a valid FeatureCollection for count=1';
  }

  summary.sampleFeatureCount = sample.features.length;
  if (sample.features.length === 0) {
    return 'GetFeature returned no sample to verify coordinate order';
  }

  const [feature] = sample.features;
  const properties = feature?.properties;
  if (
    feature?.type !== 'Feature' ||
    (properties !== null &&
      (!properties ||
        typeof properties !== 'object' ||
        Array.isArray(properties)))
  )
    return 'GetFeature returned an invalid Feature';

  if (layer.id === 'icmbio_embargos') {
    const rawKeys = new Set(
      Object.keys(properties ?? {}).map((key) => key.toLowerCase()),
    );
    summary.rawSensitiveKeys = {
      cpf_cnpj: rawKeys.has('cpf_cnpj'),
      autuado: rawKeys.has('autuado'),
    };
  }

  const extent = [Infinity, Infinity, -Infinity, -Infinity];
  if (
    !inspectGeometry(feature.geometry, extent) ||
    extent[0] > sampleMaxLng ||
    extent[2] < sampleMinLng ||
    extent[1] > sampleMaxLat ||
    extent[3] < sampleMinLat
  )
    return 'GetFeature did not return valid longitude/latitude coordinates in the requested extent';

  summary.coordinateOrder = 'lng_lat';
  return null;
}

async function verifyLayer(layer) {
  const startedAt = new Date();
  const summary = {
    capabilities: false,
    sampleFeatureCount: null,
    coordinateOrder: null,
  };
  let errorMessage = 'GetCapabilities verification failed';
  try {
    const capabilitiesXml = await fetchCapabilitiesXml(layer);
    if (
      !capabilitiesXml ||
      /ExceptionReport/iu.test(capabilitiesXml) ||
      !/WFS_Capabilities/iu.test(capabilitiesXml) ||
      !capabilitiesXml.includes(layer.typeName) ||
      !capabilitiesXml.includes('application/json')
    ) {
      return { startedAt, summary, errorMessage };
    }
    summary.capabilities = true;
    errorMessage = 'GetFeature verification failed';
    const sample = await fetchWfsJson(layer, 'GetFeature', {
      typeNames: layer.typeName,
      count: '1',
      srsName: 'EPSG:4326',
      bbox: `${sampleBbox},EPSG:4326`,
    });
    errorMessage = validateSample(sample, layer, summary);
  } catch {
    // Upstream errors or response data can contain sensitive values.
  }
  return { startedAt, summary, errorMessage };
}

async function persistVerification(client, result) {
  const {
    layer,
    edition,
    scopeKey,
    startedAt,
    status,
    summary,
    errorMessage,
    validatedFeatureCount,
  } = result;

  try {
    await client.query('BEGIN');
    const {
      rows: [saved],
    } = await client.query(
      `INSERT INTO geo.dataset_editions (
         dataset_key, scope_key, edition, access_mode, source_name, source_url,
         license, srid, validated_feature_count, status, validation_summary, collected_at
       ) VALUES ($1, $2, $3, 'wfs_on_demand', $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (dataset_key, scope_key, edition) DO UPDATE SET
         access_mode = EXCLUDED.access_mode, source_name = EXCLUDED.source_name,
         source_url = EXCLUDED.source_url, license = EXCLUDED.license,
         srid = EXCLUDED.srid, validated_feature_count = EXCLUDED.validated_feature_count,
         status = EXCLUDED.status, validation_summary = EXCLUDED.validation_summary,
         collected_at = EXCLUDED.collected_at, updated_at = clock_timestamp()
       RETURNING id`,
      [
        layer.id,
        scopeKey,
        edition,
        layer.agency,
        layer.serviceUrl,
        layer.license,
        Number(layer.nativeCrs.split(':')[1]),
        validatedFeatureCount,
        status,
        summary,
        result.collectedAt,
      ],
    );
    await client.query(
      `INSERT INTO geo.dataset_runs (
         edition_id, dataset_key, scope_key, edition, pipeline_name, status,
         validated_feature_count, validation_summary, error_message, started_at, finished_at
       ) VALUES ($1, $2, $3, $4, 'verify_sources', $5, $6, $7, $8, $9, clock_timestamp())`,
      [
        saved.id,
        layer.id,
        scopeKey,
        edition,
        errorMessage ? 'failed' : 'succeeded',
        validatedFeatureCount,
        summary,
        errorMessage,
        startedAt,
      ],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

async function main() {
  const { values: options } = parseArgs({
    options: {
      'dry-run': { type: 'boolean', default: false },
      layer: { type: 'string' },
    },
  });
  const layers =
    options.layer === undefined
      ? layerCatalog
      : layerCatalog.filter(({ id }) => id === options.layer);
  if (layers.length === 0) {
    console.error('Unknown layer ID.');
    process.exitCode = 1;
    return;
  }

  const dryRun = options['dry-run'];
  const edition = new Date().toISOString().slice(0, 7);
  let client;
  try {
    if (!dryRun) {
      await ConfigModule.forRoot({ envFilePath: databaseEnvFilePath });
      client = new pg.Client(getDatabaseConnectionConfig(new ConfigService()));
      await client.connect();
    }
    const results = [];
    for (const layer of layers) {
      const verification = await verifyLayer(layer);
      const status = verification.errorMessage ? 'failed' : 'verified';
      const scopeKey = layer.coverageScope === 'national' ? 'BR' : 'AMZ_LEGAL';
      const validatedFeatureCount =
        status === 'verified' ? verification.summary.sampleFeatureCount : 0;
      const result = {
        layer,
        scopeKey,
        edition,
        status,
        validatedFeatureCount,
        collectedAt: new Date(),
        ...verification,
      };

      let persistenceError = null;
      if (client) {
        try {
          await persistVerification(client, result);
        } catch {
          persistenceError = 'Could not record the WFS verification';
        }
      }
      results.push({
        datasetKey: layer.id,
        scopeKey,
        status,
        validatedFeatureCount,
        validationSummary: result.summary,
        errorMessage: result.errorMessage,
        persistenceError,
      });
    }
    const passed = results.every(
      ({ status, persistenceError }) =>
        status === 'verified' && persistenceError === null,
    );
    console.log(JSON.stringify({ dryRun, edition, passed, results }, null, 2));
    process.exitCode = passed ? 0 : 1;
  } finally {
    await client?.end();
  }
}

try {
  await main();
} catch {
  console.error('WFS verification could not run.');
  process.exitCode = 1;
}
