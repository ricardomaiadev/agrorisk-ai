import { BadRequestException } from '@nestjs/common';
import { parseRiskAnalyzeBody } from './risk.validation.js';

const areaId = 'b436f451-8b59-438b-8a67-5d3257fffeb5';
const ring = [
  [-64, -10],
  [-63, -10],
  [-63, -9],
  [-64, -10],
];
const geometry = { type: 'Polygon', coordinates: [ring] };

describe('parseRiskAnalyzeBody', () => {
  it('defaults to the complete catalog in catalog order', () => {
    expect(parseRiskAnalyzeBody({ areaId })).toEqual({
      areaId,
      layerIds: ['icmbio_ucs_federais', 'icmbio_embargos', 'inpe_deter_amz'],
      limitPerLayer: null,
    });
  });

  it('normalizes Polygon, preserves requested layer order and accepts their shared max', () => {
    const layerIds = ['icmbio_embargos', 'icmbio_ucs_federais'];
    expect(
      parseRiskAnalyzeBody({ geometry, layerIds, limitPerLayer: 250 }),
    ).toEqual({
      geometry: { type: 'MultiPolygon', coordinates: [[ring]] },
      layerIds,
      limitPerLayer: 250,
    });
    expect(
      parseRiskAnalyzeBody({
        areaId,
        layerIds: ['icmbio_embargos'],
        limitPerLayer: 300,
      }).limitPerLayer,
    ).toBe(300);
  });

  it.each<unknown[]>([
    [undefined],
    [null],
    [[]],
    ['body'],
    [{}],
    [{ areaId, geometry }],
    [{ areaId, geometry: null }],
    [{ areaId: null }],
    [{ areaId: 1 }],
    [{ areaId: 'invalid' }],
    [{ areaId: areaId + '\0' }],
    [{ areaId, extra: 1 }],
    [{ geometry: { ...geometry, extra: ['\0'] } }],
    [{ geometry: { type: 'Polygon\0', coordinates: [ring] } }],
    [
      {
        geometry: {
          type: 'Polygon',
          coordinates: [[[...ring[0], '\0'], ...ring.slice(1)]],
        },
      },
    ],
    [{ geometry: { type: 'Polygon', coordinates: [ring], extra: true } }],
    [{ geometry: { type: 'Point', coordinates: [-64, -10] } }],
    [{ geometry: { type: 'MultiPolygon', coordinates: [] } }],
    [
      {
        geometry: {
          type: 'MultiPolygon',
          coordinates: Array(101).fill([ring]),
        },
      },
    ],
    [
      {
        geometry: {
          type: 'Polygon',
          coordinates: [Array(10001).fill(ring[0])],
        },
      },
    ],
    [
      {
        geometry: {
          type: 'Polygon',
          coordinates: [[...ring.slice(0, 3), [-64, -9]]],
        },
      },
    ],
    [{ areaId, layerIds: null }],
    [{ areaId, layerIds: {} }],
    [{ areaId, layerIds: [] }],
    [{ areaId, layerIds: ['icmbio_embargos', 'icmbio_embargos'] }],
    [{ areaId, layerIds: ['unknown'] }],
    [{ areaId, layerIds: [1] }],
    [{ areaId, layerIds: ['icmbio_embargos\0'] }],
    [{ areaId, limitPerLayer: 0 }],
    [{ areaId, limitPerLayer: -1 }],
    [{ areaId, limitPerLayer: 1.5 }],
    [{ areaId, limitPerLayer: '2' }],
    [{ areaId, limitPerLayer: NaN }],
    [{ areaId, limitPerLayer: Infinity }],
    [{ areaId, limitPerLayer: null }],
    [{ areaId, limitPerLayer: 201 }],
    [
      {
        areaId,
        layerIds: ['icmbio_ucs_federais', 'icmbio_embargos'],
        limitPerLayer: 251,
      },
    ],
  ])('rejects invalid input %j', (input) => {
    expect(() => parseRiskAnalyzeBody(input)).toThrow(BadRequestException);
  });
});
