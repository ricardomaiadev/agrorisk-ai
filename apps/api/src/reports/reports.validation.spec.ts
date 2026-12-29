import { BadRequestException } from '@nestjs/common';
import {
  parseAnalysisId,
  parseCompareQuery,
  parseReportQuery,
  parseReportsListQuery,
} from './reports.validation.js';

const baseId = 'b436f451-8b59-438b-8a67-5d3257fffeb5';
const targetId = 'a436f451-8b59-438b-8a67-5d3257fffeb5';

describe('report query validation', () => {
  it('defaults pagination and normalizes ISO instants for inclusive filtering', () => {
    expect(parseReportsListQuery({})).toMatchObject({ limit: 20, offset: 0 });
    expect(
      parseReportsListQuery({
        areaId: baseId,
        severity: 'high',
        completeness: 'partial',
        from: '2024-02-29T12:00:00.123456-04:00',
        to: '2024-03-01',
        limit: '100',
        offset: '10000',
      }),
    ).toEqual({
      areaId: baseId,
      severity: 'high',
      completeness: 'partial',
      from: '2024-02-29T16:00:00.123456Z',
      to: '2024-03-01T00:00:00.000Z',
      limit: 100,
      offset: 10000,
    });
  });

  it.each([
    { extra: 'yes' },
    { areaId: 'invalid' },
    { areaId: baseId + '\0' },
    { severity: ['low', 'high'] },
    { severity: 'High' },
    { completeness: 'empty' },
    { limit: '0' },
    { limit: '101' },
    { limit: '1e1' },
    { limit: '1\n' },
    { offset: '10001' },
    { offset: '-1' },
    { offset: '2.5' },
    { from: '2023-02-29' },
    { from: '2024-04-31T00:00:00Z' },
    { to: '2024-10-12T10:00:00+00:99' },
    { to: '2024-10-12T10:00:00' },
    { from: '2024-05-01T01:00:00-04:00', to: '2024-05-01T04:00:00Z' },
    { from: '2024-05-01T01:00:00.123001Z', to: '2024-05-01T01:00:00.123Z' },
  ])('rejects invalid list query %j', (query) => {
    expect(() => parseReportsListQuery(query)).toThrow(BadRequestException);
  });

  it('normalizes comparison UUIDs and rejects equal, missing, repeated or unknown inputs', () => {
    expect(
      parseCompareQuery({ baseId: baseId.toUpperCase(), targetId }),
    ).toEqual({ baseId, targetId });
    for (const query of [
      { baseId, targetId: baseId.toUpperCase() },
      { baseId },
      { baseId, targetId: targetId + '\0' },
      { baseId: [baseId, baseId], targetId },
      { baseId, targetId, extra: '' },
    ]) {
      expect(() => parseCompareQuery(query)).toThrow(BadRequestException);
    }
  });

  it('validates detail and report parameters', () => {
    expect(parseAnalysisId(baseId, {})).toBe(baseId);
    expect(() => parseAnalysisId(baseId, { format: 'json' })).toThrow(
      BadRequestException,
    );
    expect(() => parseAnalysisId(baseId + '\0', {})).toThrow(
      BadRequestException,
    );
    expect(parseReportQuery({})).toBe('json');
    expect(parseReportQuery({ format: 'csv' })).toBe('csv');
    expect(parseReportQuery({ format: 'md' })).toBe('md');
    for (const query of [
      { extension: 'md' },
      { format: 'xml' },
      { format: 'md\0' },
      { format: ['md', 'json'] },
    ]) {
      expect(() => parseReportQuery(query)).toThrow(BadRequestException);
    }
  });
});
