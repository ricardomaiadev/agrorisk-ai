import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { runDataQualityChecks } from './datasets.quality.js';
import type {
  DatasetAccessMode,
  DatasetEditionStatus,
  DatasetRunStatus,
  DatasetRunsQuery,
  DatasetsQuery,
} from './datasets.validation.js';

export interface DatasetEditionItem {
  id: string;
  datasetKey: string;
  scopeKey: string;
  edition: string;
  accessMode: DatasetAccessMode;
  sourceName: string;
  sourceUrl: string;
  sourceChecksum: string | null;
  license: string | null;
  srid: number;
  validatedFeatureCount: number;
  status: DatasetEditionStatus;
  validationSummary: Record<string, unknown>;
  collectedAt: string;
  publishedAt: string | null;
  updatedAt: string;
}

export interface DatasetRunItem {
  id: string;
  editionId: string | null;
  datasetKey: string;
  scopeKey: string;
  edition: string;
  pipelineName: string;
  dryRun: boolean;
  status: DatasetRunStatus;
  rowsChanged: number;
  validatedFeatureCount: number;
  sourceChecksum: string | null;
  validationSummary: Record<string, unknown>;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface DatasetsListResponse {
  count: number;
  editions: DatasetEditionItem[];
}

export interface DatasetRunsResponse {
  count: number;
  runs: DatasetRunItem[];
}

type EditionRow = Omit<
  DatasetEditionItem,
  'collectedAt' | 'publishedAt' | 'updatedAt'
> & {
  collectedAt: Date;
  publishedAt: Date | null;
  updatedAt: Date;
};

type RunRow = Omit<DatasetRunItem, 'startedAt' | 'finishedAt'> & {
  startedAt: Date;
  finishedAt: Date | null;
};

@Injectable()
export class DatasetsService {
  constructor(private readonly database: DatabaseService) {}

  async findEditions(query: DatasetsQuery): Promise<DatasetsListResponse> {
    try {
      const { rows } = await this.database.query<EditionRow>(
        `SELECT id, dataset_key AS "datasetKey", scope_key AS "scopeKey", edition,
           access_mode AS "accessMode", source_name AS "sourceName",
           source_url AS "sourceUrl", source_checksum AS "sourceChecksum", license, srid,
           validated_feature_count AS "validatedFeatureCount", status,
           validation_summary AS "validationSummary", collected_at AS "collectedAt",
           published_at AS "publishedAt", updated_at AS "updatedAt"
         FROM geo.dataset_editions
         WHERE ($1::varchar IS NULL OR dataset_key = $1)
           AND ($2::varchar IS NULL OR scope_key = $2)
           AND ($3::varchar IS NULL OR access_mode = $3)
           AND ($4::varchar IS NULL OR status = $4)
         ORDER BY updated_at DESC, dataset_key ASC, scope_key ASC`,
        [
          query.datasetKey ?? null,
          query.scopeKey ?? null,
          query.accessMode ?? null,
          query.status ?? null,
        ],
      );
      const editions = rows.map((row) => ({
        ...row,
        collectedAt: row.collectedAt.toISOString(),
        publishedAt: row.publishedAt?.toISOString() ?? null,
        updatedAt: row.updatedAt.toISOString(),
      }));
      return { count: editions.length, editions };
    } catch {
      throw new ServiceUnavailableException(
        'Database service temporarily unavailable',
      );
    }
  }

  async findRuns(query: DatasetRunsQuery): Promise<DatasetRunsResponse> {
    try {
      const { rows } = await this.database.query<RunRow>(
        `SELECT id, edition_id AS "editionId", dataset_key AS "datasetKey",
           scope_key AS "scopeKey", edition, pipeline_name AS "pipelineName",
           dry_run AS "dryRun", status, rows_changed AS "rowsChanged",
           validated_feature_count AS "validatedFeatureCount", source_checksum AS "sourceChecksum",
           validation_summary AS "validationSummary", error_message AS "errorMessage",
           started_at AS "startedAt", finished_at AS "finishedAt"
         FROM geo.dataset_runs
         WHERE ($1::varchar IS NULL OR dataset_key = $1)
           AND ($2::varchar IS NULL OR status = $2)
         ORDER BY started_at DESC
         LIMIT $3`,
        [query.datasetKey ?? null, query.status ?? null, query.limit],
      );
      const runs = rows.map((row) => ({
        ...row,
        startedAt: row.startedAt.toISOString(),
        finishedAt: row.finishedAt?.toISOString() ?? null,
      }));
      return { count: runs.length, runs };
    } catch {
      throw new ServiceUnavailableException(
        'Database service temporarily unavailable',
      );
    }
  }

  async checkQuality() {
    try {
      return await runDataQualityChecks(this.database);
    } catch {
      throw new ServiceUnavailableException(
        'Database service temporarily unavailable',
      );
    }
  }
}
