import { Test } from '@nestjs/testing';
import { DatabaseService } from '../database/database.service.js';
import type { BBox } from './layers.catalog.js';
import { LayersService } from './layers.service.js';
import { parseLayerId, type LayerFeaturesQuery } from './layers.validation.js';
import {
  LayersWfsClient,
  normalizeUpstreamProperties,
  type UpstreamFeatures,
} from './layers.wfs.js';

const layer = parseLayerId('inpe_deter_amz');
const areaId = 'b436f451-8b59-438b-8a67-5d3257fffeb5';
const bbox: BBox = [-65, -11, -62, -9];
const fetchedAt = '2026-12-25T08:00:00.000Z';
const ring = [
  [-64, -10],
  [-63, -10],
  [-63, -9.5],
  [-64, -10],
];
const polygon = {
  type: 'Polygon' as const,
  coordinates: [ring.map(([x, y]): [number, number] => [x, y])],
};
const geometry = { type: 'MultiPolygon', coordinates: [polygon.coordinates] };
const sourceFeature = {
  geometry: polygon,
  properties: normalizeUpstreamProperties(layer.id, 'deter.1', {
    classname: 'DESMATAMENTO_CR',
  }),
};
const upstream: UpstreamFeatures = {
  features: [],
  matchedCount: 0,
  fetchedAt,
  cached: false,
};
const row = {
  idx: 0,
  output_geom: geometry,
  bbox: [-64, -10, -63, -9.5],
  feature_area_ha: 20,
  overlap_area_ha: null,
  overlap_pct: null,
  valid_count: 1,
};

describe('LayersService', () => {
  const query = vi.fn();
  const fetchFeatures = vi.fn<LayersWfsClient['fetchFeatures']>();
  let service: LayersService;

  const getFeatures = (filters: Partial<LayerFeaturesQuery> = {}) =>
    service.getFeatures(layer, { bbox, areaId: null, limit: 2, ...filters });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        LayersService,
        { provide: DatabaseService, useValue: { query } },
        { provide: LayersWfsClient, useValue: { fetchFeatures } },
      ],
    }).compile();
    service = module.get(LayersService);
  });

  beforeEach(() => {
    query.mockReset();
    fetchFeatures.mockReset().mockResolvedValue(upstream);
  });

  it('returns outside coverage before evaluating the query span', async () => {
    const collection = await getFeatures({ bbox: [0, 0, 20, 20] });
    expect(collection).toMatchObject({
      features: [],
      metadata: {
        count: 0,
        matchedCount: 0,
        truncated: false,
        sourceStatus: 'outside_coverage',
        coverageStatus: 'outside_coverage',
        sourceMessage:
          'Área fora da cobertura territorial oficial da camada (Amazônia Legal). Não é possível confirmar ausência de ocorrências.',
      },
    });
    expect(collection).not.toHaveProperty('bbox');
    expect(fetchFeatures).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('rejects an oversized query with the correct partial coverage status', async () => {
    const collection = await getFeatures({ bbox: [-46, -10, -41, -9] });
    expect(collection.metadata).toMatchObject({
      sourceStatus: 'bbox_too_large',
      coverageStatus: 'partial',
      sourceMessage:
        'Recorte acima do limite máximo de 3° para consulta sob demanda desta camada. Aproxime o mapa ou selecione uma área menor.',
    });
    expect(collection).not.toHaveProperty('bbox');
    expect(fetchFeatures).not.toHaveBeenCalled();
  });

  it('queries the effective bbox for partial coverage and omits bbox for a successful empty result', async () => {
    const partial: BBox = [-45, -10, -43, -9];
    const collection = await getFeatures({ bbox: partial });
    expect(collection).toMatchObject({
      features: [],
      metadata: {
        sourceStatus: 'available',
        coverageStatus: 'partial',
        sourceMessage: expect.stringContaining('parcialmente fora'),
        fetchedAt,
      },
    });
    expect(collection).not.toHaveProperty('bbox');
    expect(fetchFeatures).toHaveBeenCalledExactlyOnceWith(layer, partial, 2);
    expect(query).not.toHaveBeenCalled();
  });

  it('returns 404 for a missing AOI before evaluating coverage or calling WFS', async () => {
    query.mockResolvedValue({ rows: [] });
    await expect(getFeatures({ areaId })).rejects.toMatchObject({
      message: 'Area of interest not found',
      status: 404,
    });
    expect(query).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('WHERE id = $1::uuid'),
      [areaId],
    );
    expect(fetchFeatures).not.toHaveBeenCalled();
  });

  it('short-circuits disjoint AOI and bbox with coverage based on the AOI', async () => {
    query.mockResolvedValue({
      rows: [{ id: areaId, bbox: [-45, -10, -43, -9] }],
    });
    const collection = await getFeatures({ areaId });
    expect(collection).toMatchObject({
      features: [],
      metadata: {
        sourceStatus: 'available',
        coverageStatus: 'partial',
        count: 0,
        matchedCount: 0,
        truncated: false,
        cached: false,
      },
    });
    expect(collection).not.toHaveProperty('bbox');
    expect(fetchFeatures).not.toHaveBeenCalled();
  });

  it('omits the bbox and reports every skipped feature if there are no polygon candidates', async () => {
    fetchFeatures.mockResolvedValue({
      ...upstream,
      matchedCount: 3,
      features: [{ ...sourceFeature, geometry: null }],
    });
    const collection = await getFeatures();
    expect(collection).not.toHaveProperty('bbox');
    expect(collection.metadata).toMatchObject({
      count: 0,
      matchedCount: 3,
      truncated: true,
      invalidGeometriesSkipped: 1,
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('counts rejected polygons and builds the collection bounds from delivered geometries', async () => {
    fetchFeatures.mockResolvedValue({
      ...upstream,
      cached: true,
      matchedCount: 4,
      features: [
        sourceFeature,
        { ...sourceFeature, geometry: null },
        sourceFeature,
        {
          ...sourceFeature,
          properties: { ...sourceFeature.properties, featureKey: 'deter.2' },
        },
      ],
    });
    query.mockResolvedValue({
      rows: [
        { ...row, valid_count: 2 },
        { ...row, idx: 3, bbox: [-62.5, -9.8, -62, -9.4], valid_count: 2 },
      ],
    });
    const collection = await getFeatures();
    expect(collection.bbox).toEqual([-64, -10, -62, -9.4]);
    expect(collection.features.map(({ id }) => id)).toEqual([
      'inpe_deter_amz:deter.1',
      'inpe_deter_amz:deter.2',
    ]);
    expect(collection.features[0]).toMatchObject({
      type: 'Feature',
      geometry,
      properties: { featureAreaHa: 20, overlapAreaHa: null, overlapPct: null },
    });
    expect(collection.metadata).toMatchObject({
      count: 2,
      matchedCount: 4,
      truncated: false,
      cached: true,
      invalidGeometriesSkipped: 2,
    });
    expect(query).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('jsonb_to_recordset($1::jsonb)'),
      [
        JSON.stringify(
          [0, 2, 3].map((idx) => ({ idx, geometry: JSON.stringify(polygon) })),
        ),
      ],
    );
  });

  it('intersects envelopes and includes AOI overlap without counting filtered candidates as invalid', async () => {
    const aoiGeomJson = JSON.stringify({ type: 'MultiPolygon', coordinates: [polygon.coordinates] });
    query.mockResolvedValueOnce({
      rows: [{ id: areaId, bbox: [-64, -12, -61, -10], geom_4674_json: aoiGeomJson }],
    });
    query.mockResolvedValueOnce({
      rows: [{ ...row, valid_count: 2, overlap_area_ha: 10, overlap_pct: 25 }],
    });
    fetchFeatures.mockResolvedValue({
      ...upstream,
      features: [sourceFeature, sourceFeature, sourceFeature],
      matchedCount: 5,
    });
    const collection = await getFeatures({ areaId });
    expect(fetchFeatures).toHaveBeenCalledExactlyOnceWith(
      layer,
      [-64, -11, -62, -10],
      2,
    );
    expect(query).toHaveBeenLastCalledWith(
      expect.stringContaining('ST_Intersects(a.geom, valid.geom_4674)'),
      [
        JSON.stringify(
          [0, 1, 2].map((idx) => ({ idx, geometry: JSON.stringify(polygon) })),
        ),
        aoiGeomJson,
      ],
    );
    expect(collection.features[0].properties).toMatchObject({
      overlapAreaHa: 10,
      overlapPct: 25,
    });
    expect(collection.metadata).toMatchObject({
      count: 1,
      matchedCount: 5,
      truncated: true,
      invalidGeometriesSkipped: 1,
    });
  });

  it('marks truncated when numberMatched is null and the page fills the limit', async () => {
    fetchFeatures.mockResolvedValue({
      ...upstream,
      matchedCount: null,
      features: [sourceFeature, sourceFeature],
    });
    query.mockResolvedValueOnce({
      rows: [
        { ...row, idx: 0, valid_count: 2 },
        { ...row, idx: 1, valid_count: 2 },
      ],
    });
    const collection = await getFeatures({ limit: 2 });
    expect(collection.metadata.truncated).toBe(true);
  });

  it('keeps the validity count when every valid feature misses the AOI', async () => {
    query.mockResolvedValueOnce({
      rows: [{ id: areaId, bbox, geom_4674_json: JSON.stringify(geometry) }],
    });
    query.mockResolvedValueOnce({ rows: [{ idx: null, valid_count: 1 }] });
    fetchFeatures.mockResolvedValue({ ...upstream, features: [sourceFeature] });
    const collection = await getFeatures({ areaId, bbox: null });
    expect(collection.metadata.invalidGeometriesSkipped).toBe(0);
    expect(collection.features).toEqual([]);
    expect(collection).not.toHaveProperty('bbox');
  });

  it('masks database failures during both AOI lookup and normalization', async () => {
    query.mockRejectedValue(new Error('private connection detail'));
    const expected = {
      message: 'Database service temporarily unavailable',
      status: 503,
    };
    await expect(getFeatures({ areaId })).rejects.toMatchObject(expected);
    expect(fetchFeatures).not.toHaveBeenCalled();

    fetchFeatures.mockResolvedValue({ ...upstream, features: [sourceFeature] });
    await expect(getFeatures()).rejects.toMatchObject(expected);
  });
});
