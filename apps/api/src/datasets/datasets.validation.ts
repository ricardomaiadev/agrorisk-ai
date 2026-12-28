import { BadRequestException } from '@nestjs/common';

const accessModes = ['postgis_reference', 'wfs_on_demand'] as const;
const editionStatuses = ['published', 'verified', 'failed'] as const;
const runStatuses = ['succeeded', 'failed'] as const;

export type DatasetAccessMode = (typeof accessModes)[number];
export type DatasetEditionStatus = (typeof editionStatuses)[number];
export type DatasetRunStatus = (typeof runStatuses)[number];

function validateQuery(query: Record<string, unknown>, fields: string[]) {
  for (const [key, value] of Object.entries(query)) {
    if (!fields.includes(key)) {
      throw new BadRequestException('Unknown query parameter');
    }
    if (typeof value !== 'string' || value.includes('\0')) {
      throw new BadRequestException(
        `${key} must be a single string without NUL characters`,
      );
    }
  }
  return query as Record<string, string | undefined>;
}

function boundedKey(value: string | undefined, field: string, max: number) {
  if (value === undefined) return undefined;
  if (value.length < 1 || value.length > max) {
    throw new BadRequestException(
      `${field} must contain between 1 and ${max} characters`,
    );
  }
  return value;
}

function enumValue<T extends string>(
  value: string | undefined,
  field: string,
  allowed: readonly T[],
): T | undefined {
  if (value === undefined) return undefined;
  const matched = allowed.find((option) => option === value);
  if (matched === undefined) {
    throw new BadRequestException(
      `${field} must be one of ${allowed.join(', ')}`,
    );
  }
  return matched;
}

export function parseDatasetsQuery(rawQuery: Record<string, unknown>) {
  const query = validateQuery(rawQuery, [
    'datasetKey',
    'scopeKey',
    'accessMode',
    'status',
  ]);
  return {
    datasetKey: boundedKey(query.datasetKey?.trim(), 'datasetKey', 64),
    scopeKey: boundedKey(query.scopeKey?.trim().toUpperCase(), 'scopeKey', 32),
    accessMode: enumValue(query.accessMode, 'accessMode', accessModes),
    status: enumValue(query.status, 'status', editionStatuses),
  };
}

export function parseDatasetRunsQuery(rawQuery: Record<string, unknown>) {
  const query = validateQuery(rawQuery, ['datasetKey', 'status', 'limit']);
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (
    query.limit !== undefined &&
    (!/^\d+$/u.test(query.limit) || limit < 1 || limit > 100)
  ) {
    throw new BadRequestException('limit must be an integer between 1 and 100');
  }
  return {
    datasetKey: boundedKey(query.datasetKey?.trim(), 'datasetKey', 64),
    status: enumValue(query.status, 'status', runStatuses),
    limit,
  };
}

export type DatasetsQuery = ReturnType<typeof parseDatasetsQuery>;
export type DatasetRunsQuery = ReturnType<typeof parseDatasetRunsQuery>;
