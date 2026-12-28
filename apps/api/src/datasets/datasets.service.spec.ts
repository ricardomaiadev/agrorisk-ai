import { Test } from '@nestjs/testing';
import { DatabaseService } from '../database/database.service.js';
import { DatasetsService } from './datasets.service.js';
import {
  parseDatasetRunsQuery,
  parseDatasetsQuery,
} from './datasets.validation.js';

describe(DatasetsService.name, () => {
  const query = vi.fn();
  const date = new Date('2026-12-28T10:30:00-04:00');
  let service: DatasetsService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        DatasetsService,
        { provide: DatabaseService, useValue: { query } },
      ],
    }).compile();
    service = module.get(DatasetsService);
  });

  beforeEach(() => {
    query.mockReset();
  });

  it('parameterizes edition filters and serializes dates as UTC', async () => {
    const filters = parseDatasetsQuery({
      datasetKey: "quoted'key",
      scopeKey: 'ro',
      accessMode: 'postgis_reference',
      status: 'published',
    });
    const row = {
      id: 'edition-id',
      datasetKey: filters.datasetKey,
      scopeKey: 'RO',
      edition: '2025',
      accessMode: 'postgis_reference',
      sourceName: 'IBGE',
      sourceUrl: 'https://example.test',
      sourceChecksum: null,
      license: null,
      srid: 4674,
      validatedFeatureCount: 52,
      status: 'published',
      validationSummary: { backfilled: true },
      collectedAt: date,
      publishedAt: date,
      updatedAt: date,
    };
    query.mockResolvedValueOnce({ rows: [row] });
    expect(await service.findEditions(filters)).toEqual({
      count: 1,
      editions: [
        {
          ...row,
          collectedAt: date.toISOString(),
          publishedAt: date.toISOString(),
          updatedAt: date.toISOString(),
        },
      ],
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining(
        'ORDER BY updated_at DESC, dataset_key ASC, scope_key ASC',
      ),
      ["quoted'key", 'RO', 'postgis_reference', 'published'],
    );
    expect(query.mock.calls[0][0]).not.toContain("quoted'key");
  });

  it('parameterizes the run limit and keeps nullable audit fields', async () => {
    const row = {
      id: 'run-id',
      editionId: null,
      datasetKey: 'inpe_deter_amz',
      scopeKey: 'AMZ_LEGAL',
      edition: '2026-12',
      pipelineName: 'verify_sources',
      dryRun: false,
      status: 'failed',
      rowsChanged: 0,
      validatedFeatureCount: 0,
      sourceChecksum: null,
      validationSummary: {},
      errorMessage: 'Verification failed',
      startedAt: date,
      finishedAt: null,
    };
    query.mockResolvedValueOnce({ rows: [row] });
    expect(
      await service.findRuns(
        parseDatasetRunsQuery({ status: 'failed', limit: '5' }),
      ),
    ).toEqual({
      count: 1,
      runs: [{ ...row, startedAt: date.toISOString() }],
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringMatching(/ORDER BY started_at DESC\s+LIMIT \$3/u),
      [null, 'failed', 5],
    );
  });

  it('masks database errors from all three methods', async () => {
    query.mockRejectedValue(new Error('private database details'));
    for (const call of [
      () => service.findEditions(parseDatasetsQuery({})),
      () => service.findRuns(parseDatasetRunsQuery({})),
      () => service.checkQuality(),
    ]) {
      await expect(call()).rejects.toMatchObject({
        message: 'Database service temporarily unavailable',
        status: 503,
      });
    }
  });
});
