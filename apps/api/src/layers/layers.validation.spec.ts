import { BadRequestException, NotFoundException } from '@nestjs/common';
import { layerCatalog } from './layers.catalog.js';
import { parseLayerFeaturesQuery, parseLayerId } from './layers.validation.js';

const layer = parseLayerId('inpe_deter_amz');
const areaId = 'b436f451-8b59-438b-8a67-5d3257fffeb5';
const bbox = '-64.5,-11.5,-62,-9.5';

describe('layer validation', () => {
  it('resolves the three catalog entries', () => {
    for (const entry of layerCatalog)
      expect(parseLayerId(entry.id)).toBe(entry);
  });

  it('distinguishes invalid and unknown IDs', () => {
    expect(() => parseLayerId('')).toThrow(BadRequestException);
    expect(() => parseLayerId('inpe\0')).toThrow(BadRequestException);
    expect(() => parseLayerId('toString')).toThrow(NotFoundException);
  });

  it('parses either filter, both filters, and per-layer defaults and limits', () => {
    expect(parseLayerFeaturesQuery({ areaId }, layer)).toEqual({
      areaId,
      bbox: null,
      limit: 100,
    });
    expect(parseLayerFeaturesQuery({ bbox }, layer)).toEqual({
      areaId: null,
      bbox: [-64.5, -11.5, -62, -9.5],
      limit: 100,
    });
    expect(
      parseLayerFeaturesQuery(
        { areaId, bbox: '-180,-90,180,90', limit: '200' },
        layer,
      ),
    ).toEqual({
      areaId,
      bbox: [-180, -90, 180, 90],
      limit: 200,
    });
    const embargo = parseLayerId('icmbio_embargos');
    expect(parseLayerFeaturesQuery({ areaId }, embargo).limit).toBe(150);
    expect(
      parseLayerFeaturesQuery({ areaId, limit: '300' }, embargo).limit,
    ).toBe(300);
  });

  it.each<unknown[]>([
    ['-64,-9,-62'],
    ['-64,-9,-62,-8,1'],
    ['-64, ,-62,-8'],
    ['NaN,-9,-62,-8'],
    ['-64,-9,1e999,-8'],
    ['-181,-9,-62,-8'],
    ['-64,-91,-62,-8'],
    ['-64,-9,181,-8'],
    ['-64,-9,-62,91'],
    ['-64,-9,-64,-8'],
    ['-64,-8,-62,-9'],
    ['-64,-9,-62,-9'],
    ['-64,-9,-62,-8\0'],
    [[bbox]],
  ])('rejects bbox %j', (value) => {
    expect(() => parseLayerFeaturesQuery({ bbox: value }, layer)).toThrow(
      BadRequestException,
    );
  });

  it.each<unknown[]>([
    [{}],
    [{ limit: '1' }],
    [{ bbox, extra: '1' }],
    [{ bbox, areaId: 'not-a-uuid' }],
    [{ bbox, areaId: `${areaId}\0` }],
    [{ bbox, areaId: [areaId] }],
    [{ bbox, limit: '0' }],
    [{ bbox, limit: '-1' }],
    [{ bbox, limit: '201' }],
    [{ bbox, limit: '1.0' }],
    [{ bbox, limit: '1e2' }],
    [{ bbox, limit: '1\0' }],
    [{ bbox, limit: ['1', '2'] }],
    [{ bbox, limit: 10 }],
  ])('rejects query %j', (value) => {
    expect(() =>
      parseLayerFeaturesQuery(value as Record<string, unknown>, layer),
    ).toThrow(BadRequestException);
  });
});
