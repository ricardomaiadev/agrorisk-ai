import { createHash } from 'node:crypto';
import type { DatabaseService } from '../database/database.service.js';
import type {
  RiskAnalysisResponse,
  RiskService,
} from '../risk/risk.service.js';
import type { RiskAnalyzeRequest } from '../risk/risk.validation.js';
import { ReportsService } from './reports.service.js';
import {
  deleteRiskAnalysisSql,
  findRiskAnalysesSql,
  insertRiskAnalysisSql,
  listRiskAnalysesSql,
  reportDatasetEditionsSql,
} from './reports.sql.js';
import { parseReportsListQuery } from './reports.validation.js';

const id = 'b436f451-8b59-438b-8a67-5d3257fffeb5';
const areaId = 'a436f451-8b59-438b-8a67-5d3257fffeb5';
const now = new Date('2026-01-02T00:00:00.000Z');
const request: RiskAnalyzeRequest = {
  areaId,
  layerIds: ['icmbio_embargos'],
  limitPerLayer: null,
};
const geom4674Json =
  '{"type":"MultiPolygon","coordinates":[[[[-64,-10],[-63,-10],[-63,-9],[-64,-10]]]]}';
const geometryHash = createHash('sha256').update(geom4674Json).digest('hex');
const analysis: RiskAnalysisResponse = {
  methodologyVersion: '1.0.0',
  analyzedAt: now.toISOString(),
  target: {
    mode: 'area',
    areaId,
    areaName: 'Fazenda',
    origin: 'car_official',
    areaHa: 80,
    bbox: [-64, -10, -63, -9],
  },
  summary: {
    score: 0,
    severity: 'none',
    completeness: 'complete',
    evaluatedLayerCount: 1,
    requestedLayerCount: 1,
    layersWithOverlaps: 0,
    totalEvidenceCount: 0,
    totalAffectedAreaHa: 0,
    totalAffectedPct: 0,
    headline: 'Resumo',
    confidenceNote: null,
  },
  scoreBreakdown: [],
  layers: [],
  evidences: { type: 'FeatureCollection', features: [] },
};
const edition = {
  id,
  datasetKey: 'icmbio_embargos',
  scopeKey: 'BR',
  edition: '2026',
  accessMode: 'wfs_on_demand',
  sourceName: 'ICMBio',
  sourceUrl: 'https://example.com',
  sourceChecksum: null,
  status: 'verified',
  validatedFeatureCount: 0,
  collectedAt: now,
  publishedAt: null,
  updatedAt: now,
};
const datasetEditions = [
  { ...edition, collectedAt: now.toISOString(), updatedAt: now.toISOString() },
];
const summaryRow = {
  id,
  created_at: now,
  analyzed_at: now,
  methodology_version: '1.0.0',
  geometry_hash: geometryHash,
  requested_layer_ids: request.layerIds,
  area_id: areaId,
  target_mode: 'area',
  target_name: 'Fazenda',
  target_origin: 'car_official',
  target_car_code: 'RO-123',
  target_area_ha: 80,
  target_bbox: analysis.target.bbox,
  score: 0,
  severity: 'none',
  completeness: 'complete',
  evaluated_layer_count: 1,
  requested_layer_count: 1,
  layers_with_overlaps: 0,
  total_evidence_count: 0,
  total_affected_area_ha: 0,
  total_affected_pct: 0,
  headline: 'Resumo',
  confidence_note: null,
};
const detailRow = {
  ...summaryRow,
  score_breakdown: [],
  layers_snapshot: [],
  evidences_snapshot: analysis.evidences,
  dataset_editions_snapshot: datasetEditions,
};

describe('ReportsService', () => {
  const query = vi.fn();
  const analyzeWithSnapshot = vi.fn();
  const service = new ReportsService(
    { query } as unknown as DatabaseService,
    { analyzeWithSnapshot } as unknown as RiskService,
  );

  beforeEach(() => {
    query.mockReset();
    analyzeWithSnapshot.mockReset();
    analyzeWithSnapshot.mockResolvedValue({
      analysis,
      geom4674Json,
      carCode: 'RO-123',
    });
  });

  it('persists the supplied snapshot, requested layers and edition lineage using SQL parameters', async () => {
    query
      .mockResolvedValueOnce({ rows: [edition] })
      .mockResolvedValueOnce({ rows: [detailRow] });
    expect(await service.create(request)).toEqual({
      ...analysis,
      id,
      createdAt: now.toISOString(),
      geometryHash,
      requestedLayerIds: request.layerIds,
      target: { ...analysis.target, carCode: 'RO-123' },
      datasetEditions,
    });
    expect(analyzeWithSnapshot).toHaveBeenCalledExactlyOnceWith(request);
    expect(query).toHaveBeenNthCalledWith(1, reportDatasetEditionsSql, [
      geom4674Json,
      request.layerIds,
    ]);
    expect(query).toHaveBeenNthCalledWith(2, insertRiskAnalysisSql, [
      areaId,
      'area',
      'Fazenda',
      'car_official',
      'RO-123',
      80,
      analysis.target.bbox,
      geom4674Json,
      geometryHash,
      '1.0.0',
      request.layerIds,
      0,
      'none',
      'complete',
      1,
      1,
      0,
      0,
      0,
      0,
      'Resumo',
      null,
      '[]',
      '[]',
      JSON.stringify(analysis.evidences),
      JSON.stringify(datasetEditions),
      now.toISOString(),
    ]);
  });

  it('returns lightweight ordered page data and preserves the total for empty pages', async () => {
    query
      .mockResolvedValueOnce({
        rows: [
          {
            total_count: '2',
            items: [{ ...summaryRow, dataset_edition_count: 1 }],
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ total_count: '2', items: [] }] });
    const page = await service.list(
      parseReportsListQuery({ areaId, severity: 'none', limit: '1' }),
    );
    expect(page).toMatchObject({
      count: 1,
      totalCount: 2,
      limit: 1,
      offset: 0,
      items: [{ id, datasetEditionCount: 1 }],
    });
    expect(page.items[0]).not.toHaveProperty('evidences');
    expect(listRiskAnalysesSql).not.toContain('evidences_snapshot');
    expect(query).toHaveBeenCalledWith(listRiskAnalysesSql, [
      areaId,
      'none',
      null,
      null,
      null,
      1,
      0,
    ]);
    expect(await service.list(parseReportsListQuery({ offset: '10' }))).toEqual(
      { count: 0, totalCount: 2, limit: 20, offset: 10, items: [] },
    );
  });

  it('handles missing records in lookup, comparison and deletion', async () => {
    query.mockResolvedValue({ rows: [] });
    await expect(service.findOne(id)).rejects.toMatchObject({ status: 404 });
    await expect(service.compare(id, areaId)).rejects.toMatchObject({
      status: 404,
    });
    await expect(service.remove(id)).rejects.toMatchObject({ status: 404 });
    expect(query).toHaveBeenNthCalledWith(2, findRiskAnalysesSql, [
      [id, areaId],
    ]);
    expect(query).toHaveBeenNthCalledWith(3, deleteRiskAnalysisSql, [id]);
  });

  it('returns a generic database failure and does not attempt an insert after a lineage lookup error', async () => {
    query.mockRejectedValue(new Error('private database details'));
    await expect(service.create(request)).rejects.toMatchObject({
      status: 503,
      message: 'Database service temporarily unavailable',
    });
    expect(query).toHaveBeenCalledTimes(1);
  });
});
