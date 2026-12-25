import type { BBox } from './layers.catalog.js';
import { parseLayerId } from './layers.validation.js';
import {
  isValidPolygonalGeometry,
  LayersWfsClient,
  normalizeUpstreamProperties,
} from './layers.wfs.js';

const layer = parseLayerId('icmbio_embargos');
const bbox: BBox = [-64.5, -11.5, -62, -9.5];
const ring = [
  [-64, -10],
  [-63, -10],
  [-63, -9],
  [-64, -10],
];
const geometry = { type: 'Polygon', coordinates: [ring] };
const privateProperties = {
  cpf_cnpj: '123.456.789-00',
  autuado: 'Pessoa privada',
};
const collection = {
  type: 'FeatureCollection',
  numberMatched: 341,
  features: [
    {
      id: 'embargos_icmbio.1',
      type: 'Feature',
      geometry,
      properties: {
        numero_emb: 'XYZ',
        nome_uc: 'Parque',
        ...privateProperties,
      },
    },
  ],
};

describe('LayersWfsClient', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let client: LayersWfsClient;

  beforeEach(() => {
    client = new LayersWfsClient();
    fetchMock
      .mockReset()
      .mockImplementation(async () =>
        Response.json(collection, {
          headers: { 'Content-Type': 'application/geo+json; charset=utf-8' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('requests longitude/latitude, enforces the source timeout, and strips embargo PII before caching', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const result = await client.fetchFeatures(layer, bbox, 1);
    expect(timeout).toHaveBeenCalledExactlyOnceWith(12_000);
    const [url, options] = fetchMock.mock.calls[0];
    if (!(url instanceof URL)) throw new Error('Expected a WFS URL');
    expect(url.href).not.toContain('urn:ogc:def:crs:EPSG::4326');
    const requestUrl = url;
    expect(requestUrl.origin + requestUrl.pathname).toBe(layer.serviceUrl);
    expect(Object.fromEntries(requestUrl.searchParams)).toEqual({
      service: 'WFS',
      version: '2.0.0',
      request: 'GetFeature',
      typeNames: 'ICMBio:embargos_icmbio',
      outputFormat: 'application/json',
      srsName: 'EPSG:4326',
      count: '1',
      bbox: '-64.5,-11.5,-62,-9.5,EPSG:4326',
    });
    expect(options).toEqual({
      method: 'GET',
      headers: { Accept: 'application/geo+json, application/json' },
      signal: expect.any(AbortSignal),
    });
    expect(result).toMatchObject({
      matchedCount: 341,
      cached: false,
      features: [
        { geometry, properties: { title: 'Embargo XYZ', subtitle: 'Parque' } },
      ],
    });
    expect(result.features[0].properties.attributes).toEqual({
      numero_emb: 'XYZ',
      nome_uc: 'Parque',
    });
    expect(JSON.stringify(result)).not.toMatch(
      /cpf_cnpj|autuado|Pessoa privada/u,
    );
    const reused = await client.fetchFeatures(layer, bbox, 1);
    expect(reused).toEqual({ ...result, cached: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const nearby = await client.fetchFeatures(
      layer,
      [-64.50001, -11.5, -62, -9.5],
      1,
    );
    expect(nearby.cached).toBe(false);
    expect(nearby.features).toEqual(result.features);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('separates cache entries by layer and limit, expires them after five minutes, and clears them', async () => {
    vi.useFakeTimers();
    const deter = parseLayerId('inpe_deter_amz');
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const first = await client.fetchFeatures(layer, bbox, 1);
    await client.fetchFeatures(layer, bbox, 2);
    await client.fetchFeatures(deter, bbox, 1);
    expect(timeout).toHaveBeenLastCalledWith(18_000);
    vi.advanceTimersByTime(5 * 60_000 - 1);
    expect(await client.fetchFeatures(layer, bbox, 1)).toEqual({
      ...first,
      cached: true,
    });
    vi.advanceTimersByTime(1);
    expect((await client.fetchFeatures(layer, bbox, 1)).cached).toBe(false);
    client.clearCache();
    expect((await client.fetchFeatures(layer, bbox, 1)).cached).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('evicts the oldest cache entry after the fiftieth distinct query', async () => {
    for (let limit = 1; limit <= 51; limit++)
      await client.fetchFeatures(layer, bbox, limit);
    expect((await client.fetchFeatures(layer, bbox, 2)).cached).toBe(true);
    expect((await client.fetchFeatures(layer, bbox, 1)).cached).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(52);
  });

  it.each<unknown[]>([
    ['timeout', new DOMException('timeout detail', 'TimeoutError')],
    ['network error', new TypeError('fetch failed')],
    ['HTTP 500', Response.json({}, { status: 500 })],
    ['HTTP 206', Response.json(collection, { status: 206 })],
    [
      'HTML',
      new Response('<html>error</html>', {
        headers: { 'content-type': 'text/html' },
      }),
    ],
    [
      'OGC exception',
      new Response('<ows:ExceptionReport/>', {
        headers: { 'content-type': 'application/xml' },
      }),
    ],
    [
      'invalid JSON',
      new Response('<ows:ExceptionReport/>', {
        headers: { 'content-type': 'application/json' },
      }),
    ],
    ['wrong collection type', Response.json({ type: 'Feature', features: [] })],
    ['missing features', Response.json({ type: 'FeatureCollection' })],
  ])(
    'maps %s to a structured 503 and allows retry',
    async (_label, failure) => {
      if (failure instanceof Response) fetchMock.mockResolvedValueOnce(failure);
      else fetchMock.mockRejectedValueOnce(failure);
      await expect(client.fetchFeatures(layer, bbox, 1)).rejects.toMatchObject({
        response: {
          statusCode: 503,
          error: 'Service Unavailable',
          code: 'UPSTREAM_SOURCE_UNAVAILABLE',
          layerId: 'icmbio_embargos',
          sourceStatus: 'unavailable',
          message:
            'Fonte oficial temporariamente indisponível. Não é possível confirmar ausência de ocorrências.',
        },
      });
      expect((await client.fetchFeatures(layer, bbox, 1)).cached).toBe(false);
    },
  );

  it('reports an unknown match count and preserves invalid geometries for counting', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        type: 'FeatureCollection',
        numberMatched: 'unknown',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [-64, -10] },
          },
        ],
      }),
    );
    expect(await client.fetchFeatures(layer, bbox, 1)).toMatchObject({
      matchedCount: null,
      features: [{ geometry: null }],
    });
  });
});

describe('upstream normalization', () => {
  it('maps conservation fields and falls back to the source feature key', () => {
    const props = normalizeUpstreamProperties('icmbio_ucs_federais', 5, {
      grupo: 'Proteção integral',
      uf: 'RO',
      municipio: 'Porto Velho',
      ha_total: '23.5',
      cria_ano: 2001,
      org_gestor: null,
      esfera: { private: true },
      cd_cnuc: true,
      other: 'dropped',
    });
    expect(props).toMatchObject({
      featureKey: '5',
      title: '5',
      subtitle: 'Proteção integral',
      category: null,
      status: 'Proteção integral',
      stateAbbr: 'RO',
      municipality: 'Porto Velho',
      reportedAreaHa: 23.5,
      referenceDate: '2001',
    });
    expect(props.attributes).toEqual({
      grupo: 'Proteção integral',
      uf: 'RO',
      municipio: 'Porto Velho',
      ha_total: '23.5',
      cria_ano: 2001,
      org_gestor: null,
    });
  });

  it('normalizes an embargo date and area with safe title fallbacks', () => {
    expect(
      normalizeUpstreamProperties('icmbio_embargos', 'e.1', {
        ...privateProperties,
        data: '2026-03-04Z',
        area: '12.50',
        tipo_infra: 'Supressão',
        julgamento: 'Pendente',
      }),
    ).toMatchObject({
      title: 'e.1',
      subtitle: null,
      referenceDate: '2026-03-04',
      reportedAreaHa: 12.5,
      category: 'Supressão',
      status: 'Pendente',
    });
  });

  it('converts DETER areas to rounded hectares and normalizes display data', () => {
    expect(
      normalizeUpstreamProperties('inpe_deter_amz', 'd.1', {
        areamunkm: '0.12345678',
        municipality: 'Nova Mamoré',
        uf: 'RO',
        view_date: '2020-05-29',
        publish_month: 6,
        classname: 'DESMATAMENTO_CR',
      }),
    ).toMatchObject({
      title: 'DESMATAMENTO_CR',
      category: 'DESMATAMENTO_CR',
      subtitle: 'Nova Mamoré / RO',
      status: '6',
      referenceDate: '2020-05-29',
      reportedAreaHa: 12.3457,
    });
    expect(
      normalizeUpstreamProperties('inpe_deter_amz', 'd.2', {}),
    ).toMatchObject({
      title: 'Alerta DETER',
      reportedAreaHa: null,
    });
  });

  it('accepts Polygon and MultiPolygon geometries', () => {
    expect(isValidPolygonalGeometry(geometry)).toBe(true);
    expect(
      isValidPolygonalGeometry({ type: 'MultiPolygon', coordinates: [[ring]] }),
    ).toBe(true);
  });

  it.each<unknown[]>([
    [null],
    [{ type: 'MultiPolygon', coordinates: [] }],
    [{ type: 'MultiPolygon', coordinates: [[]] }],
    [{ type: 'Polygon', coordinates: [[]] }],
    [{ type: 'Polygon', coordinates: [ring.slice(0, 3)] }],
    [
      {
        type: 'Polygon',
        coordinates: [[...ring.slice(0, 3), [-64, Infinity]]],
      },
    ],
    [{ type: 'Polygon', coordinates: [[...ring.slice(0, 3), [-181, -10]]] }],
    [{ type: 'Polygon', coordinates: [[...ring.slice(0, 3), ['-64', -10]]] }],
    [{ type: 'Polygon', coordinates: [[...ring.slice(0, 3), [-63, -10]]] }],
    [{ type: 'Point', coordinates: [-64, -10] }],
  ])('rejects geometry %j', (value) => {
    expect(isValidPolygonalGeometry(value)).toBe(false);
  });
});
