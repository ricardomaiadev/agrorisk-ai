import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  AiFinding,
  AiQueryResponse,
  AiStatusResponse,
  AiSynthesisResponse,
} from '../src/ai/ai.types.js';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';

const analysisId = 'abcdef01-1111-4111-8111-111111111111';
const baseId = 'abcdef02-1111-4111-8111-111111111111';
const partialId = 'abcdef03-1111-4111-8111-111111111111';
const missingId = 'abcdef04-1111-4111-8111-111111111111';
const date = '2026-01-01T00:00:00.000Z';
const bbox = [-63, -10, -62, -9];
const evidence = {
  type: 'Feature',
  id: 'embargo:1',
  bbox,
  properties: {
    evidenceId: 'embargo:1',
    layerId: 'icmbio_embargos',
    layerShortName: 'Embargos',
    featureKey: '1',
    title: 'Embargo registrado',
    status: 'ativo',
    overlapAreaHa: 2,
    overlapPct: 20,
  },
};
const edition = {
  id: 'edition-1',
  datasetKey: 'embargos',
  scopeKey: 'BR',
  edition: '2026',
  sourceName: 'ICMBio',
  accessMode: 'wfs_on_demand',
  status: 'verified',
  updatedAt: date,
  collectedAt: date,
  sourceChecksum: 'a',
};
const layer = {
  layerId: 'icmbio_embargos',
  layerName: 'Embargos ICMBio',
  shortName: 'Embargos',
  status: 'evaluated',
  coverageStatus: 'full',
  intersectedFeatureCount: 1,
  overlapAreaHa: 2,
  overlapPct: 20,
  points: 12,
  message: null,
  truncated: false,
  invalidGeometriesSkipped: 0,
};
const row = {
  id: analysisId,
  created_at: date,
  analyzed_at: date,
  methodology_version: '1.0.0',
  geometry_hash: 'geometry',
  requested_layer_ids: ['icmbio_embargos'],
  target_mode: 'geometry',
  area_id: null,
  target_name: 'Private AOI',
  target_origin: null,
  target_car_code: 'private-car',
  target_area_ha: 10,
  target_bbox: bbox,
  score: 12,
  severity: 'low',
  completeness: 'complete',
  evaluated_layer_count: 1,
  requested_layer_count: 1,
  layers_with_overlaps: 1,
  total_evidence_count: 1,
  total_affected_area_ha: 2,
  total_affected_pct: 20,
  headline: 'Sobreposição confirmada.',
  confidence_note: null,
  score_breakdown: [
    {
      code: 'embargo_overlap',
      layerId: 'icmbio_embargos',
      label: 'Embargo',
      points: 12,
      rationale: 'Sobreposição de 2 ha.',
    },
  ],
  layers_snapshot: [layer],
  evidences_snapshot: { type: 'FeatureCollection', features: [evidence] },
  dataset_editions_snapshot: [edition],
};
const base = {
  ...row,
  id: baseId,
  score: 5,
  requested_layer_ids: ['icmbio_embargos', 'inpe_deter_amz'],
  layers_snapshot: [
    layer,
    {
      ...layer,
      layerId: 'inpe_deter_amz',
      shortName: 'DETER',
      status: 'unavailable',
    },
  ],
  evidences_snapshot: { type: 'FeatureCollection', features: [] },
  dataset_editions_snapshot: [{ ...edition, edition: '2025' }],
};
const partial = {
  ...row,
  id: partialId,
  score: null,
  severity: 'inconclusive',
  completeness: 'partial',
  headline: 'Análise inconclusiva.',
  confidence_note: 'Cobertura parcial.',
  score_breakdown: [],
  layers_snapshot: [
    {
      ...layer,
      coverageStatus: 'partial',
      truncated: true,
      invalidGeometriesSkipped: 2,
    },
    {
      ...layer,
      layerId: 'inpe_deter_amz',
      shortName: 'DETER',
      status: 'unavailable',
      message: 'A fonte não respondeu.',
    },
    {
      ...layer,
      layerId: 'icmbio_ucs_federais',
      shortName: 'UCs',
      status: 'outside_coverage',
      coverageStatus: 'outside_coverage',
    },
    {
      ...layer,
      layerId: 'test_bbox',
      shortName: 'Camada teste',
      status: 'bbox_too_large',
    },
  ],
  evidences_snapshot: { type: 'FeatureCollection', features: [] },
};
const externalOutput = {
  executiveSummary: 'O relatório registra o resultado das fontes consultadas.',
  findings: [
    {
      title: 'Relatório consultado',
      explanation: 'A evidência vem do snapshot.',
      severity: 'info',
      citationIds: ['analysis:abcdef01', 'evidence:inventada'],
    },
  ],
  coverageAndLimitations: [],
  recommendedActions: [],
};

let app: NestFastifyApplication | undefined;
const queryDb = vi.fn((_sql: string, [ids]: [string[]]) => {
  return Promise.resolve({
    rows: [row, base, partial].filter(({ id }) => ids.includes(id)),
  });
});

async function start(
  options: { external?: boolean; rate?: number; userinfo?: boolean } = {},
) {
  vi.stubEnv(
    'AI_PROVIDER',
    options.external ? 'openai_compatible' : 'local_deterministic',
  );
  vi.stubEnv(
    'AI_BASE_URL',
    options.userinfo
      ? 'https://test-user:test-password@model.test/v1/'
      : 'https://model.test/v1/',
  );
  vi.stubEnv('AI_RATE_LIMIT_PER_MIN', String(options.rate ?? 30));
  vi.stubEnv('AI_TIMEOUT_MS', '1000');
  vi.stubEnv('AI_MODEL', '');
  vi.stubEnv('AI_API_KEY', 'secret-test-key');
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(DatabaseService)
    .useValue({ query: queryDb })
    .compile();
  app = module.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
    { logger: false },
  );
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

afterEach(async () => {
  await app?.close();
  app = undefined;
  queryDb.mockClear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function assertReferencedOnly(
  body: { citations: { id: string }[] },
  findings: AiFinding[],
) {
  expect(body.citations.map(({ id }) => id).sort()).toEqual(
    [...new Set(findings.flatMap(({ citationIds }) => citationIds))].sort(),
  );
}

describe('AI endpoints', () => {
  it('reports provider settings and the current quota without credentials', async () => {
    await expect(start({ external: true, userinfo: true })).rejects.toThrow(
      'Invalid AI_BASE_URL configuration',
    );
    const api = await start({ external: true });
    const response = await api.inject('/ai/status');
    expect(response.statusCode).toBe(200);
    expect(response.json<AiStatusResponse>()).toMatchObject({
      provider: 'openai_compatible',
      configuredExternal: true,
      model: 'llama3.1',
      timeoutMs: 1000,
      rateLimit: { maxRequestsPerMinute: 30, remaining: 30, resetInSeconds: 0 },
    });
    expect(response.json<AiStatusResponse>().guidedIntents).toHaveLength(6);
    expect(response.body).not.toMatch(
      /secret-test-key|test-user|test-password|apiKey/,
    );
    expect((await api.inject('/ai/status?x=1')).statusCode).toBe(400);
  });

  it('synthesizes saved complete and inconclusive snapshots with verifiable citations', async () => {
    const api = await start();
    for (const id of [analysisId, partialId]) {
      const response = await api.inject({
        method: 'POST',
        url: '/ai/synthesize',
        payload: { analysisId: id },
      });
      expect(response.statusCode).toBe(200);
      const body = response.json<AiSynthesisResponse>();
      expect(body).toMatchObject({
        analysisId: id,
        methodologyVersion: '1.0.0',
        provider: { kind: 'local_deterministic', mode: 'deterministic' },
        executiveSummary: expect.any(String),
        recommendedActions: expect.any(Array),
        grounding: {
          grounded: true,
          hasInsufficientEvidence: id === partialId,
          blockedCitationCount: 0,
        },
      });
      assertReferencedOnly(body, body.findings);
      if (id === partialId)
        expect(body.coverageAndLimitations.join(' ')).toContain(
          'não comprova ausência de ocorrências',
        );
      else
        expect(body.citations).toContainEqual(
          expect.objectContaining({ id: 'evidence:embargo:1', bbox }),
        );
    }
  });

  it.each([
    ['explain_score', analysisId, {}, '12 pontos'],
    ['largest_overlaps', analysisId, {}, '2 ha (20%'],
    ['coverage_gaps', partialId, {}, 'geometrias inválidas ignoradas: 2'],
    ['data_lineage', analysisId, {}, 'WFS sob demanda'],
    [
      'compare_changes',
      analysisId,
      { compareWithAnalysisId: baseId },
      '7 pontos',
    ],
    ['custom', analysisId, { question: 'Qual a pontuação?' }, '12 pontos'],
    [
      'custom',
      analysisId,
      { question: 'Qual o preço da soja nessa área?' },
      'não pode ser respondida',
    ],
  ])(
    'answers %s for %s using the stored evidence',
    async (intent, id, extra, expected) => {
      const api = await start();
      const response = await api.inject({
        method: 'POST',
        url: '/ai/query',
        payload: { analysisId: id, intent, ...extra },
      });
      expect(response.statusCode).toBe(200);
      const body = response.json<AiQueryResponse>();
      expect(
        [
          body.answer,
          ...body.keyPoints.map(({ explanation }) => explanation),
        ].join(' '),
      ).toContain(expected);
      assertReferencedOnly(body, body.keyPoints);
      if (expected === 'não pode ser respondida') {
        expect(body).toMatchObject({
          answeredWithEvidence: false,
          outOfScopeNotice: expect.any(String),
          keyPoints: [],
          citations: [],
        });
      } else {
        expect(body).toMatchObject({
          answeredWithEvidence: true,
          outOfScopeNotice: null,
        });
      }
      if (intent === 'compare_changes') {
        expect(queryDb.mock.calls[1][1]).toEqual([[baseId, analysisId]]);
        expect(body.coverageAndLimitations.join(' ')).toContain('DETER');
        expect(
          body.keyPoints.map(({ explanation }) => explanation).join(' '),
        ).toContain('2025 → 2026');
      }
      if (intent === 'coverage_gaps') {
        expect(body.coverageAndLimitations.join(' ')).toMatch(
          /consulta truncada.*fonte indisponível.*fora da cobertura territorial.*excede o limite/,
        );
      }
    },
  );

  it('returns cited LLM output, blocks fabricated citations and bypasses external fetch for unsupported questions', async () => {
    const api = await start({ external: true });
    const answer = {
      answer: 'A pontuação resulta dos fatores registrados.',
      answeredWithEvidence: true,
      outOfScopeNotice: null,
      keyPoints: externalOutput.findings,
      coverageAndLimitations: [],
    };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          choices: [{ message: { content: JSON.stringify(externalOutput) } }],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          choices: [{ message: { content: JSON.stringify(answer) } }],
        }),
      );
    vi.stubGlobal('fetch', fetch);
    const response = await api.inject({
      method: 'POST',
      url: '/ai/synthesize',
      payload: { analysisId },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      provider: { mode: 'llm', fallbackReason: null },
      grounding: { blockedCitationCount: 1 },
      citations: [{ id: 'analysis:abcdef01' }],
    });
    const guided = await api.inject({
      method: 'POST',
      url: '/ai/query',
      payload: { analysisId, intent: 'explain_score' },
    });
    expect(guided.statusCode).toBe(200);
    expect(guided.json()).toMatchObject({
      provider: { mode: 'llm' },
      answer: answer.answer,
      grounding: { blockedCitationCount: 1 },
      citations: [{ id: 'analysis:abcdef01' }],
    });
    const custom = await api.inject({
      method: 'POST',
      url: '/ai/query',
      payload: {
        analysisId,
        intent: 'custom',
        question: 'Quem é o proprietário?',
      },
    });
    expect(custom.statusCode).toBe(200);
    expect(custom.json()).toMatchObject({
      provider: { mode: 'deterministic' },
      answeredWithEvidence: false,
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('falls back after prohibited claims and classifies timeout and unavailable responses', async () => {
    const api = await start({ external: true });
    const prohibited = {
      ...externalOutput,
      executiveSummary: 'Imóvel regular e livre de restrições.',
    };
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({
            choices: [{ message: { content: JSON.stringify(prohibited) } }],
          }),
        )
        .mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'))
        .mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'))
        .mockResolvedValueOnce(
          new Response('internal provider detail', { status: 500 }),
        ),
    );
    const synthesize = (allowFallback: boolean) =>
      api.inject({
        method: 'POST',
        url: '/ai/synthesize',
        payload: { analysisId: partialId, allowFallback },
      });
    const violation = await synthesize(true);
    expect(violation.json()).toMatchObject({
      provider: { mode: 'llm_fallback', fallbackReason: 'grounding_violation' },
    });
    expect(violation.body).not.toContain(prohibited.executiveSummary);
    const timeout = await synthesize(true);
    expect(timeout.json()).toMatchObject({
      provider: { mode: 'llm_fallback', fallbackReason: 'timeout' },
    });
    expect((await synthesize(false)).statusCode).toBe(504);
    const unavailable = await synthesize(false);
    expect(unavailable.statusCode).toBe(503);
    expect(unavailable.body).not.toContain('internal provider detail');
  });

  it('shares quota across both POST routes and provides Retry-After', async () => {
    const api = await start({ rate: 1 });
    expect(
      (
        await api.inject({
          method: 'POST',
          url: '/ai/synthesize',
          payload: { analysisId },
        })
      ).statusCode,
    ).toBe(200);
    const response = await api.inject({
      method: 'POST',
      url: '/ai/query',
      payload: { analysisId, intent: 'explain_score' },
    });
    expect(response.statusCode).toBe(429);
    expect(response.json()).toEqual({
      message: 'AI rate limit exceeded. Try again later.',
    });
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
    expect(Number(response.headers['retry-after'])).toBeLessThanOrEqual(60);
    expect(
      (await api.inject('/ai/status')).json<AiStatusResponse>().rateLimit
        .remaining,
    ).toBe(0);
  });

  it('rejects invalid inputs and propagates missing snapshots and generic database failures', async () => {
    const api = await start();
    const post = (url: string, payload: object) =>
      api.inject({ method: 'POST', url, payload });
    for (const [url, payload] of [
      ['/ai/synthesize?x=1', { analysisId }],
      ['/ai/synthesize', { analysisId, extra: true }],
      ['/ai/synthesize', { analysisId: analysisId + '\0' }],
      ['/ai/query?x=1', { analysisId, intent: 'coverage_gaps' }],
      ['/ai/query', { analysisId, intent: 'custom', 'x\0': true }],
      ['/ai/query', { analysisId, intent: 'custom', question: 'chuva\0' }],
      ['/ai/query', { analysisId, intent: 'custom', question: 'a' }],
      ['/ai/query', { analysisId, intent: 'custom' }],
      [
        '/ai/query',
        {
          analysisId,
          intent: 'compare_changes',
          compareWithAnalysisId: analysisId.toUpperCase(),
        },
      ],
    ] as const)
      expect((await post(url, payload)).statusCode).toBe(400);
    expect(queryDb).not.toHaveBeenCalled();
    expect(
      (await post('/ai/synthesize', { analysisId: missingId })).statusCode,
    ).toBe(404);
    expect(
      (
        await post('/ai/query', {
          analysisId,
          intent: 'compare_changes',
          compareWithAnalysisId: missingId,
        })
      ).statusCode,
    ).toBe(404);
    queryDb.mockRejectedValueOnce(new Error('private database detail'));
    const failure = await post('/ai/query', {
      analysisId,
      intent: 'data_lineage',
    });
    expect(failure.statusCode).toBe(503);
    expect(failure.body).toContain('Database service temporarily unavailable');
    expect(failure.body).not.toContain('private database detail');
  });
});
