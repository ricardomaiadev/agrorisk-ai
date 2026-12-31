import { createHash } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { QueryResultRow } from 'pg';
import { DatabaseService } from '../database/database.service.js';
import type { DatasetEditionItem } from '../datasets/datasets.service.js';
import {
  RiskService,
  type RiskAnalysisResponse,
} from '../risk/risk.service.js';
import type { RiskAnalyzeRequest } from '../risk/risk.validation.js';
import {
  compareRiskAnalyses,
  type RiskComparisonResponse,
} from './reports.compare.js';
import {
  deleteRiskAnalysisSql,
  findRiskAnalysesSql,
  insertRiskAnalysisSql,
  listRiskAnalysesSql,
  reportDatasetEditionsSql,
} from './reports.sql.js';
import type { ReportsListQuery } from './reports.validation.js';

export type DatasetEditionSnapshot = Omit<
  DatasetEditionItem,
  'license' | 'srid' | 'validationSummary'
>;

export interface RiskAnalysisRecord extends RiskAnalysisResponse {
  id: string;
  createdAt: string;
  geometryHash: string;
  requestedLayerIds: RiskAnalyzeRequest['layerIds'];
  target: RiskAnalysisResponse['target'] & { carCode: string | null };
  datasetEditions: DatasetEditionSnapshot[];
}

export type RiskAnalysisSummaryItem = Omit<
  RiskAnalysisRecord,
  'scoreBreakdown' | 'layers' | 'evidences' | 'datasetEditions'
> & { datasetEditionCount: number };

type EditionRow = Omit<
  DatasetEditionSnapshot,
  'collectedAt' | 'publishedAt' | 'updatedAt'
> & {
  collectedAt: Date;
  publishedAt: Date | null;
  updatedAt: Date;
};

interface AnalysisSummaryRow {
  id: string;
  created_at: Date | string;
  analyzed_at: Date | string;
  methodology_version: RiskAnalysisRecord['methodologyVersion'];
  geometry_hash: string;
  requested_layer_ids: RiskAnalysisRecord['requestedLayerIds'];
  target_mode: RiskAnalysisRecord['target']['mode'];
  area_id: string | null;
  target_name: string | null;
  target_origin: RiskAnalysisRecord['target']['origin'];
  target_car_code: string | null;
  target_area_ha: number;
  target_bbox: RiskAnalysisRecord['target']['bbox'];
  score: number | null;
  severity: RiskAnalysisRecord['summary']['severity'];
  completeness: RiskAnalysisRecord['summary']['completeness'];
  evaluated_layer_count: number;
  requested_layer_count: number;
  layers_with_overlaps: number;
  total_evidence_count: number;
  total_affected_area_ha: number;
  total_affected_pct: number;
  headline: string;
  confidence_note: string | null;
}

interface AnalysisRow extends AnalysisSummaryRow {
  score_breakdown: RiskAnalysisRecord['scoreBreakdown'];
  layers_snapshot: RiskAnalysisRecord['layers'];
  evidences_snapshot: RiskAnalysisRecord['evidences'];
  dataset_editions_snapshot: DatasetEditionSnapshot[];
}

interface PageRow {
  total_count: string;
  items: (AnalysisSummaryRow & { dataset_edition_count: number })[];
}

function mapSummary(row: AnalysisSummaryRow) {
  return {
    id: row.id,
    createdAt: new Date(row.created_at).toISOString(),
    analyzedAt: new Date(row.analyzed_at).toISOString(),
    methodologyVersion: row.methodology_version,
    geometryHash: row.geometry_hash,
    requestedLayerIds: row.requested_layer_ids,
    target: {
      mode: row.target_mode,
      areaId: row.area_id,
      areaName: row.target_name,
      origin: row.target_origin,
      carCode: row.target_car_code,
      areaHa: row.target_area_ha,
      bbox: row.target_bbox,
    },
    summary: {
      score: row.score,
      severity: row.severity,
      completeness: row.completeness,
      evaluatedLayerCount: row.evaluated_layer_count,
      requestedLayerCount: row.requested_layer_count,
      layersWithOverlaps: row.layers_with_overlaps,
      totalEvidenceCount: row.total_evidence_count,
      totalAffectedAreaHa: row.total_affected_area_ha,
      totalAffectedPct: row.total_affected_pct,
      headline: row.headline,
      confidenceNote: row.confidence_note,
    },
  };
}

function mapRecord(row: AnalysisRow): RiskAnalysisRecord {
  return {
    ...mapSummary(row),
    scoreBreakdown: row.score_breakdown,
    layers: row.layers_snapshot,
    evidences: row.evidences_snapshot,
    datasetEditions: row.dataset_editions_snapshot,
  };
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly risk: RiskService,
  ) {}

  async create(request: RiskAnalyzeRequest): Promise<RiskAnalysisRecord> {
    const { analysis, geom4674Json, carCode } =
      await this.risk.analyzeWithSnapshot(request);
    const { target, summary } = analysis;
    if (target.areaHa <= 0) {
      throw new BadRequestException(
        'Target area must be positive at analysis precision',
      );
    }

    const geometryHash = createHash('sha256')
      .update(geom4674Json)
      .digest('hex');
    const editions = await this.query<EditionRow>(reportDatasetEditionsSql, [
      geom4674Json,
      request.layerIds,
    ]);
    const datasetEditions: DatasetEditionSnapshot[] = editions.map((row) => ({
      ...row,
      collectedAt: row.collectedAt.toISOString(),
      publishedAt: row.publishedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
    }));
    const [row] = await this.query<AnalysisRow>(insertRiskAnalysisSql, [
      target.areaId,
      target.mode,
      target.areaName,
      target.origin,
      carCode,
      target.areaHa,
      target.bbox,
      geom4674Json,
      geometryHash,
      analysis.methodologyVersion,
      request.layerIds,
      summary.score,
      summary.severity,
      summary.completeness,
      summary.evaluatedLayerCount,
      summary.requestedLayerCount,
      summary.layersWithOverlaps,
      summary.totalEvidenceCount,
      summary.totalAffectedAreaHa,
      summary.totalAffectedPct,
      summary.headline,
      summary.confidenceNote,
      JSON.stringify(analysis.scoreBreakdown),
      JSON.stringify(analysis.layers),
      JSON.stringify(analysis.evidences),
      JSON.stringify(datasetEditions),
      analysis.analyzedAt,
    ]);
    return mapRecord(row);
  }

  async list(query: ReportsListQuery) {
    const [page] = await this.query<PageRow>(listRiskAnalysesSql, [
      query.areaId ?? null,
      query.severity ?? null,
      query.completeness ?? null,
      query.from ?? null,
      query.to ?? null,
      query.limit,
      query.offset,
    ]);
    const items: RiskAnalysisSummaryItem[] = page.items.map((row) => ({
      ...mapSummary(row),
      datasetEditionCount: row.dataset_edition_count,
    }));
    return {
      count: items.length,
      totalCount: Number(page.total_count),
      limit: query.limit,
      offset: query.offset,
      items,
    };
  }

  async findOne(id: string): Promise<RiskAnalysisRecord> {
    const [row] = await this.query<AnalysisRow>(findRiskAnalysesSql, [[id]]);
    if (!row) throw new NotFoundException('Risk analysis not found');
    return mapRecord(row);
  }

  async compare(
    baseId: string,
    targetId: string,
  ): Promise<RiskComparisonResponse>;
  async compare(
    baseId: string,
    targetId: string,
    includeSnapshot: true,
  ): Promise<{
    comparison: RiskComparisonResponse;
    targetSnapshot: RiskAnalysisRecord;
  }>;
  async compare(baseId: string, targetId: string, includeSnapshot = false) {
    const rows = await this.query<AnalysisRow>(findRiskAnalysesSql, [
      [baseId, targetId],
    ]);
    const base = rows.find(({ id }) => id === baseId);
    const target = rows.find(({ id }) => id === targetId);
    if (!base || !target)
      throw new NotFoundException('Risk analysis not found');
    const targetSnapshot = mapRecord(target);
    const comparison = compareRiskAnalyses(mapRecord(base), targetSnapshot);
    return includeSnapshot ? { comparison, targetSnapshot } : comparison;
  }

  async remove(id: string): Promise<void> {
    const [row] = await this.query<{ id: string }>(deleteRiskAnalysisSql, [id]);
    if (!row) throw new NotFoundException('Risk analysis not found');
  }

  private async query<Row extends QueryResultRow>(
    sql: string,
    params: readonly unknown[],
  ): Promise<Row[]> {
    try {
      return (await this.database.query<Row>(sql, params)).rows;
    } catch {
      throw new ServiceUnavailableException(
        'Database service temporarily unavailable',
      );
    }
  }
}
