import { BadRequestException } from '@nestjs/common';
import {
  parseDatasetRunsQuery,
  parseDatasetsQuery,
} from './datasets.validation.js';

describe('dataset query validation', () => {
  it('normalizes edition keys and accepts supported filters', () => {
    expect(
      parseDatasetsQuery({
        datasetKey: ' ibge_municipalities ',
        scopeKey: ' ro ',
        accessMode: 'postgis_reference',
        status: 'published',
      }),
    ).toEqual({
      datasetKey: 'ibge_municipalities',
      scopeKey: 'RO',
      accessMode: 'postgis_reference',
      status: 'published',
    });
    expect(
      parseDatasetsQuery({
        datasetKey: 'a'.repeat(64),
        scopeKey: 'b'.repeat(32),
      }),
    ).toMatchObject({ datasetKey: 'a'.repeat(64), scopeKey: 'B'.repeat(32) });
  });

  it.each<unknown[]>([
    [{ extra: 'value' }],
    [{ datasetKey: ['one', 'two'] }],
    [{ datasetKey: 'x\0' }],
    [{ scopeKey: '\0RO' }],
    [{ datasetKey: ' '.repeat(4) }],
    [{ datasetKey: 'a'.repeat(65) }],
    [{ scopeKey: 'b'.repeat(33) }],
    [{ scopeKey: 'ß'.repeat(17) }],
    [{ accessMode: 'WFS_ON_DEMAND' }],
    [{ status: 'succeeded' }],
    [{ status: null }],
  ])('rejects invalid edition parameters %j', (query) => {
    expect(() => parseDatasetsQuery(query as Record<string, unknown>)).toThrow(
      BadRequestException,
    );
  });

  it('defaults the run limit and accepts both bounds', () => {
    expect(parseDatasetRunsQuery({}).limit).toBe(20);
    expect(parseDatasetRunsQuery({ limit: '1' }).limit).toBe(1);
    expect(
      parseDatasetRunsQuery({
        limit: '100',
        datasetKey: ' inpe_deter_amz ',
        status: 'failed',
      }),
    ).toEqual({ limit: 100, datasetKey: 'inpe_deter_amz', status: 'failed' });
  });

  it.each<unknown[]>([
    [{ scopeKey: 'RO' }],
    [{ limit: ['20'] }],
    [{ limit: '20\0' }],
    [{ limit: '0' }],
    [{ limit: '101' }],
    [{ limit: '1.5' }],
    [{ limit: '1e1' }],
    [{ limit: '0x10' }],
    [{ limit: '' }],
    [{ limit: 20 }],
    [{ status: 'published' }],
    [{ datasetKey: ' ' }],
  ])('rejects invalid run parameters %j', (query) => {
    expect(() =>
      parseDatasetRunsQuery(query as Record<string, unknown>),
    ).toThrow(BadRequestException);
  });
});
