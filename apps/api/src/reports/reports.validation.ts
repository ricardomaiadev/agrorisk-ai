import { BadRequestException } from '@nestjs/common';
import { parseAreaId } from '../areas/areas.validation.js';
import { riskMethodology } from '../risk/risk.methodology.js';
import type { RiskCompleteness } from '../risk/risk.scoring.js';

const severities = riskMethodology.severityBands.map(
  ({ severity }) => severity,
);
const completenessValues = [
  'complete',
  'partial',
  'insufficient',
] as const satisfies readonly RiskCompleteness[];
const formats = ['json', 'csv', 'md'] as const;

export type ReportFormat = (typeof formats)[number];

function validateQuery(
  raw: Record<string, unknown>,
  allowed: readonly string[],
) {
  for (const [key, value] of Object.entries(raw)) {
    if (!allowed.includes(key)) {
      throw new BadRequestException('Unknown query parameter');
    }
    if (typeof value !== 'string' || value.includes('\0')) {
      throw new BadRequestException(
        `${key} must be a single string without NUL characters`,
      );
    }
  }
  return raw as Record<string, string | undefined>;
}

function enumValue<T extends string>(
  value: string | undefined,
  field: string,
  allowed: readonly T[],
): T | undefined {
  if (value === undefined) return undefined;
  const match = allowed.find((option) => option === value);
  if (match === undefined) {
    throw new BadRequestException(
      `${field} must be one of ${allowed.join(', ')}`,
    );
  }
  return match;
}

function integer(
  value: string | undefined,
  field: string,
  min: number,
  max: number,
  fallback: number,
): number {
  if (value === undefined) return fallback;
  const number = Number(value);
  if (!/^\d+$/u.test(value) || number < min || number > max) {
    throw new BadRequestException(
      `${field} must be an integer between ${min} and ${max}`,
    );
  }
  return number;
}

function isoDate(value: string | undefined, field: string): string | undefined {
  if (value === undefined) return undefined;
  const match =
    /^(\d{4})-(\d{2})-(\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d))?$/u.exec(
      value,
    );
  if (match && match[1] !== '0000') {
    const day = `${match[1]}-${match[2]}-${match[3]}`;
    const midnight = new Date(day);
    const instant = new Date(value);
    if (
      Number.isFinite(midnight.getTime()) &&
      midnight.toISOString().startsWith(day) &&
      Number.isFinite(instant.getTime()) &&
      instant.getUTCFullYear() > 0 &&
      instant.getUTCFullYear() <= 9999
    ) {
      const utc = instant.toISOString();
      const fraction = /\.(\d+)/u.exec(value)?.[1] ?? '';
      return `${utc.slice(0, 19)}.${fraction.replace(/0+$/u, '').padEnd(3, '0')}Z`;
    }
  }
  throw new BadRequestException(
    `${field} must be a valid ISO 8601 date or timestamp with a timezone`,
  );
}

export function parseReportsListQuery(raw: Record<string, unknown>) {
  const query = validateQuery(raw, [
    'areaId',
    'severity',
    'completeness',
    'from',
    'to',
    'limit',
    'offset',
  ]);
  const from = isoDate(query.from, 'from');
  const to = isoDate(query.to, 'to');
  if (
    from !== undefined &&
    to !== undefined &&
    from.slice(0, -1) > to.slice(0, -1)
  ) {
    throw new BadRequestException('from must be before or equal to to');
  }
  return {
    areaId: query.areaId === undefined ? undefined : parseAreaId(query.areaId),
    severity: enumValue(query.severity, 'severity', severities),
    completeness: enumValue(
      query.completeness,
      'completeness',
      completenessValues,
    ),
    from,
    to,
    limit: integer(query.limit, 'limit', 1, 100, 20),
    offset: integer(query.offset, 'offset', 0, 10000, 0),
  };
}

export type ReportsListQuery = ReturnType<typeof parseReportsListQuery>;

export function parseCompareQuery(raw: Record<string, unknown>) {
  const { baseId, targetId } = validateQuery(raw, ['baseId', 'targetId']);
  if (baseId === undefined || targetId === undefined) {
    throw new BadRequestException('baseId and targetId are required');
  }
  const base = parseAreaId(baseId).toLowerCase();
  const target = parseAreaId(targetId).toLowerCase();
  if (base === target) {
    throw new BadRequestException('baseId and targetId must be different');
  }
  return { baseId: base, targetId: target };
}

export function assertEmptyQuery(raw: Record<string, unknown>): void {
  validateQuery(raw, []);
}

export function parseAnalysisId(id: string, raw: Record<string, unknown>) {
  validateQuery(raw, []);
  return parseAreaId(id);
}

export function parseReportQuery(raw: Record<string, unknown>): ReportFormat {
  const { format } = validateQuery(raw, ['format']);
  return enumValue(format, 'format', formats) ?? 'json';
}
