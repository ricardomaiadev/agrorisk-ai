import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AreaGeometry } from '../areas/areas.validation.js';
import { DatabaseService } from '../database/database.service.js';
import type { LayerId } from '../layers/layers.catalog.js';
import {
  normalizeUpstreamProperties,
  LayersWfsClient,
  type UpstreamFeatures,
} from '../layers/layers.wfs.js';
import { RiskService } from './risk.service.js';
import {
  riskIntersectionsSql,
  riskTargetFromAreaSql,
  riskTargetFromGeometrySql,
} from './risk.sql.js';
import { parseRiskAnalyzeBody } from './risk.validation.js';

const areaId = 'b436f451-8b59-438b-8a67-5d3257fffeb5';
const geometry: AreaGeometry = {
  type: 'MultiPolygon',
  coordinates: [
    [
      [
        [-64, -10],
        [-63, -10],
        [-63, -9],
        [-64, -10],
      ],
    ],
  ],
};
const snapshot = {
  area_ha: 100,
  bbox: [-64, -10, -63, -9],
  geom_4674_json: JSON.stringify(geometry),
};
const fetchedAt = '2026-12-28T12:00:00.000Z';
const emptySource = { features: [], matchedCount: 0, fetchedAt, cached: false };
const uc = 'icmbio_ucs_federais';
const embargo = 'icmbio_embargos';
const deter = 'inpe_deter_amz';

function feature(
  layerId: LayerId,
  id: string,
  raw: unknown = {},
  shape: AreaGeometry | null = geometry,
) {
  return {
    geometry: shape,
    properties: normalizeUpstreamProperties(layerId, id, raw),
  };
}

describe('RiskService', () => {
  const query = vi.fn<DatabaseService['query']>();
  const fetchFeatures = vi.fn<LayersWfsClient['fetchFeatures']>();
  let service: RiskService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        RiskService,
        { provide: DatabaseService, useValue: { query } },
        { provide: LayersWfsClient, useValue: { fetchFeatures } },
      ],
    }).compile();
    service = module.get(RiskService);
  });

  beforeEach(() => {
    vi.resetAllMocks();
    query.mockResolvedValue({
      rows: [snapshot],
      rowCount: 1,
      command: 'SELECT',
      oid: 0,
      fields: [],
    });
    fetchFeatures.mockResolvedValue(emptySource);
  });

  it('queries the saved target, uses default limits and reports a complete zero', async () => {
    query.mockResolvedValueOnce({
      rows: [{ ...snapshot, id: areaId, name: 'Fazenda', origin: 'imported' }],
      rowCount: 1,
      command: 'SELECT',
      oid: 0,
      fields: [],
    });
    const result = await service.analyze(parseRiskAnalyzeBody({ areaId }));
    expect(query).toHaveBeenCalledExactlyOnceWith(riskTargetFromAreaSql, [
      areaId,
    ]);
    expect(
      fetchFeatures.mock.calls.map(([layer, bbox, limit]) => [
        layer.id,
        bbox,
        limit,
      ]),
    ).toEqual([
      [uc, snapshot.bbox, 100],
      [embargo, snapshot.bbox, 150],
      [deter, snapshot.bbox, 100],
    ]);
    expect(result.target).toEqual({
      mode: 'area',
      areaId,
      areaName: 'Fazenda',
      origin: 'imported',
      areaHa: 100,
      bbox: snapshot.bbox,
    });
    expect(result.summary).toMatchObject({
      score: null,
      severity: 'inconclusive',
      completeness: 'partial',
      evaluatedLayerCount: 3,
      totalEvidenceCount: 0,
    });
    expect(result.layers[2]).toMatchObject({
      layerId: deter,
      coverageStatus: 'partial',
    });
    expect(result.evidences).toEqual({
      type: 'FeatureCollection',
      features: [],
    });

    const nationalOnly = await service.analyze(
      parseRiskAnalyzeBody({
        areaId,
        layerIds: [uc, embargo],
      }),
    );
    expect(nationalOnly.summary).toMatchObject({
      score: 0,
      severity: 'none',
      completeness: 'complete',
      evaluatedLayerCount: 2,
      totalEvidenceCount: 0,
    });
  });

  it('skips coverage and span failures before calling WFS', async () => {
    query.mockResolvedValueOnce({
      rows: [{ ...snapshot, bbox: [-64, -24, -57, -20] }],
      rowCount: 1,
      command: 'SELECT',
      oid: 0,
      fields: [],
    });
    const result = await service.analyze(parseRiskAnalyzeBody({ geometry }));
    expect(fetchFeatures).toHaveBeenCalledTimes(1);
    expect(
      result.layers.map(({ status, coverageStatus }) => [
        status,
        coverageStatus,
      ]),
    ).toEqual([
      ['evaluated', 'full'],
      ['bbox_too_large', 'full'],
      ['outside_coverage', 'outside_coverage'],
    ]);
    expect(result.summary).toMatchObject({
      score: null,
      severity: 'inconclusive',
      completeness: 'partial',
    });
  });

  it('reports partial coverage and keeps the original bbox for the WFS request', async () => {
    const bbox = [-60, -19, -59, -17];
    query.mockResolvedValueOnce({
      rows: [{ ...snapshot, bbox }],
      rowCount: 1,
      command: 'SELECT',
      oid: 0,
      fields: [],
    });
    const result = await service.analyze(
      parseRiskAnalyzeBody({ geometry, layerIds: [deter], limitPerLayer: 2 }),
    );
    expect(fetchFeatures).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: deter }),
      bbox,
      2,
    );
    expect(result.layers[0]).toMatchObject({
      status: 'evaluated',
      coverageStatus: 'partial',
      message: expect.any(String),
    });
    expect(result.summary).toMatchObject({
      score: null,
      completeness: 'partial',
    });
  });

  it('batches concurrent layers and preserves confirmed evidence when a source fails', async () => {
    let finishUc!: (result: UpstreamFeatures) => void;
    fetchFeatures.mockImplementation((layer) => {
      if (layer.id === uc)
        return new Promise((resolve) => {
          finishUc = resolve;
        });
      if (layer.id === deter)
        return Promise.reject(new Error('private upstream details'));
      return Promise.resolve({
        ...emptySource,
        matchedCount: null,
        features: [feature(embargo, 'z'), feature(embargo, 'a')],
      });
    });
    const row = (
      layer_id: LayerId,
      idx: number,
      overlap_area_ha: number,
      bbox: number[],
    ) => ({
      layer_id,
      idx,
      overlap_area_ha,
      bbox,
      output_geom: geometry,
      feature_area_ha: 120,
      overlap_pct: overlap_area_ha,
    });
    query
      .mockResolvedValueOnce({
        rows: [snapshot],
        rowCount: 1,
        command: 'SELECT',
        oid: 0,
        fields: [],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            total_affected_area_ha: 19,
            total_affected_pct: 19,
            layer_stats: [
              {
                layer_id: uc,
                valid_count: 2,
                overlap_area_ha: 12,
                overlap_pct: 12,
              },
              {
                layer_id: embargo,
                valid_count: 2,
                overlap_area_ha: 10,
                overlap_pct: 10,
              },
            ],
            evidences: [
              row(uc, 0, 10, [-64, -10, -63.5, -9.5]),
              row(embargo, 0, 10, [-63.8, -10, -63.4, -9.4]),
              row(embargo, 1, 10, [-63.7, -9.9, -63.2, -9.1]),
              row(uc, 1, 11, [-63.9, -9.9, -63.1, -9.3]),
            ],
          },
        ],
        rowCount: 1,
        command: 'SELECT',
        oid: 0,
        fields: [],
      });
    const pending = service.analyze(
      parseRiskAnalyzeBody({ geometry, limitPerLayer: 2 }),
    );
    await vi.waitFor(() => expect(fetchFeatures).toHaveBeenCalledTimes(3));
    finishUc({
      ...emptySource,
      matchedCount: 5,
      cached: true,
      features: [
        feature(uc, 'uc-a', { grupo: 'PROTEÇÃO INTEGRAL' }),
        feature(uc, 'uc-b'),
        feature(uc, 'js-invalid', {}, null),
        feature(uc, 'sql-invalid'),
      ],
    });

    const result = await pending;
    expect(query).toHaveBeenCalledTimes(2);
    expect(query).toHaveBeenNthCalledWith(1, riskTargetFromGeometrySql, [
      JSON.stringify(geometry),
    ]);
    expect(query).toHaveBeenNthCalledWith(2, riskIntersectionsSql, [
      snapshot.geom_4674_json,
      expect.any(String),
    ]);
    const params = query.mock.calls[1][1];
    expect(JSON.parse(String(params?.[1]))).toEqual([
      { layer_id: uc, idx: 0, geometry },
      { layer_id: uc, idx: 1, geometry },
      { layer_id: uc, idx: 3, geometry },
      { layer_id: embargo, idx: 0, geometry },
      { layer_id: embargo, idx: 1, geometry },
    ]);
    expect(result.summary).toMatchObject({
      score: 81,
      severity: 'critical',
      completeness: 'partial',
      totalAffectedAreaHa: 19,
      totalAffectedPct: 19,
      layersWithOverlaps: 2,
      confidenceNote: expect.any(String),
    });
    expect(result.layers).toMatchObject([
      {
        layerId: uc,
        truncated: true,
        invalidGeometriesSkipped: 2,
        points: 33,
        cached: true,
        fetchedAt,
      },
      {
        layerId: embargo,
        truncated: true,
        invalidGeometriesSkipped: 0,
        points: 38,
      },
      {
        layerId: deter,
        status: 'unavailable',
        layerSeverity: null,
        matchedCount: null,
        points: 0,
      },
    ]);
    expect(result.evidences.features.map(({ id }) => id)).toEqual([
      `${uc}:uc-b`,
      `${embargo}:a`,
      `${embargo}:z`,
      `${uc}:uc-a`,
    ]);
    expect(result.evidences.bbox).toEqual([-64, -10, -63.1, -9.1]);
    expect(JSON.stringify(result)).not.toContain('private upstream details');
  });

  it('reports all upstream failures as insufficient', async () => {
    fetchFeatures.mockRejectedValue(new Error('upstream'));
    const result = await service.analyze(parseRiskAnalyzeBody({ geometry }));
    expect(result.summary).toMatchObject({
      score: null,
      severity: 'inconclusive',
      completeness: 'insufficient',
      evaluatedLayerCount: 0,
    });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('distinguishes missing targets, invalid geometry and database failures', async () => {
    const empty = {
      rows: [],
      rowCount: 0,
      command: 'SELECT',
      oid: 0,
      fields: [],
    };
    query
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce(empty)
      .mockRejectedValueOnce(new Error('private'));
    await expect(
      service.analyze(parseRiskAnalyzeBody({ areaId })),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.analyze(parseRiskAnalyzeBody({ geometry })),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.analyze(parseRiskAnalyzeBody({ geometry })),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchFeatures).not.toHaveBeenCalled();
  });

  it('masks failures in the intersection query', async () => {
    fetchFeatures.mockResolvedValue({
      ...emptySource,
      features: [feature(embargo, 'a')],
      matchedCount: 1,
    });
    query
      .mockResolvedValueOnce({
        rows: [snapshot],
        rowCount: 1,
        command: 'SELECT',
        oid: 0,
        fields: [],
      })
      .mockRejectedValueOnce(new Error('private'));
    await expect(
      service.analyze(parseRiskAnalyzeBody({ geometry, layerIds: [embargo] })),
    ).rejects.toThrow('Database service temporarily unavailable');
  });
});
