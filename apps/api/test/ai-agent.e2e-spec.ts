import { ConfigService } from '@nestjs/config';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';
import { ReportsService } from '../src/reports/reports.service.js';
import { analysisId, areaId, partialAnalysis } from './fixtures/ai-analysis.js';

const id = 'abcdef03-1111-4111-8111-111111111111';
const now = new Date('2026-01-01T00:00:00.000Z');
const row = {
  id,
  title: 'Conversa',
  active_area_id: areaId,
  active_analysis_id: analysisId,
  created_at: now,
  updated_at: now,
};
const user = {
  id: areaId,
  conversation_id: id,
  role: 'user',
  content: 'Explique os resultados',
  metadata: {},
  created_at: now,
};
const route = '/ai/conversations';
const stream = `${route}/${id}/messages/stream`;
const query = vi.fn();
let app: NestFastifyApplication;

beforeEach(async () => {
  query.mockReset();
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(DatabaseService)
    .useValue({ query })
    .overrideProvider(ReportsService)
    .useValue({ findOne: vi.fn().mockResolvedValue(partialAnalysis) })
    .overrideProvider(ConfigService)
    .useValue({
      get: (name: string) =>
        name === 'AI_RATE_LIMIT_PER_MIN' ? '3' : undefined,
    })
    .compile();
  app = module.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
    { logger: false },
  );
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterEach(async () => {
  await app.close();
});

it('guards all conversation and run routes by peer address', async () => {
  for (const [method, url] of [
    ['POST', route],
    ['GET', route],
    ['GET', `${route}/${id}`],
    ['DELETE', `${route}/${id}`],
    ['POST', stream],
    ['GET', '/ai/runs'],
  ] as const) {
    const response = await app.inject({
      method,
      url,
      remoteAddress: '198.51.100.12',
      headers: { 'x-forwarded-for': '127.0.0.1' },
    });
    expect(response.statusCode).toBe(403);
  }
  expect(query).not.toHaveBeenCalled();
});

it('creates, lists, retrieves and deletes conversations', async () => {
  query
    .mockResolvedValueOnce({ rows: [row] })
    .mockResolvedValueOnce({ rows: [{ ...row, message_count: 1 }] })
    .mockResolvedValueOnce({ rows: [row] })
    .mockResolvedValueOnce({ rows: [user] })
    .mockResolvedValueOnce({ rowCount: 1 })
    .mockResolvedValueOnce({ rows: [] });
  const created = await app.inject({
    method: 'POST',
    url: route,
    payload: {
      title: 'Conversa',
      activeAreaId: areaId,
      activeAnalysisId: analysisId,
    },
  });
  expect(created.statusCode).toBe(201);
  expect(created.json()).toMatchObject({
    id,
    title: 'Conversa',
    messageCount: 0,
    activeAreaId: areaId,
    activeAnalysisId: analysisId,
  });
  const listed = await app.inject({ method: 'GET', url: `${route}?limit=2` });
  expect(listed.json()).toMatchObject({
    count: 1,
    items: [{ id, messageCount: 1 }],
  });
  const detail = await app.inject({ method: 'GET', url: `${route}/${id}` });
  expect(detail.json()).toMatchObject({
    messageCount: 1,
    messages: [{ role: 'user', content: user.content }],
  });
  const removed = await app.inject({ method: 'DELETE', url: `${route}/${id}` });
  expect(removed.statusCode).toBe(204);
  expect(removed.body).toBe('');
  expect(
    (await app.inject({ method: 'GET', url: `${route}/${id}` })).statusCode,
  ).toBe(404);
});

it('returns JSON for invalid input and missing references before opening SSE', async () => {
  for (const request of [
    { method: 'GET', url: `${route}?extra=true` },
    { method: 'GET', url: '/ai/runs?limit=51' },
    { method: 'GET', url: `${route}/${id}%00` },
    { method: 'POST', url: stream, payload: { content: 'inv\0álido' } },
    {
      method: 'POST',
      url: `${stream}?extra=true`,
      payload: { content: 'válido' },
    },
  ] as const) {
    const response = await app.inject(request);
    expect(response.statusCode).toBe(400);
    expect(response.headers['content-type']).toContain('application/json');
  }
  expect(query).not.toHaveBeenCalled();
  query.mockRejectedValueOnce({ code: '23503', detail: 'private reference' });
  const response = await app.inject({
    method: 'POST',
    url: route,
    payload: { activeAreaId: areaId },
  });
  expect(response.statusCode).toBe(400);
  expect(response.body).not.toContain('private reference');
});

it('returns 404, 409, 400 and 429 with Retry-After before opening SSE', async () => {
  query
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [row] })
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ ...row, active_analysis_id: null }] });
  const payload = { content: user.content };
  const missing = await app.inject({ method: 'POST', url: stream, payload });
  expect(missing.statusCode).toBe(404);
  const conflict = await app.inject({ method: 'POST', url: stream, payload });
  expect(conflict.statusCode).toBe(409);
  expect(conflict.body).toContain('Nenhum provedor de IA está ativo');
  const analysis = await app.inject({
    method: 'POST',
    url: stream,
    payload: { ...payload, mode: 'deterministic_no_llm' },
  });
  expect(analysis.statusCode).toBe(400);
  const limited = await app.inject({ method: 'POST', url: stream, payload });
  expect(limited.statusCode).toBe(429);
  expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
  for (const response of [missing, conflict, analysis, limited]) {
    expect(response.headers['content-type']).toContain('application/json');
  }
  expect(query).toHaveBeenCalledTimes(4);
});

it('streams the deterministic turn via inject and lists run telemetry', async () => {
  query
    .mockResolvedValueOnce({ rows: [row] })
    .mockResolvedValueOnce({ rows: [user] })
    .mockResolvedValueOnce({ rows: [{ id: analysisId }] });
  const response = await app.inject({
    method: 'POST',
    url: stream,
    payload: { content: user.content, mode: 'deterministic_no_llm' },
  });
  expect(response.statusCode).toBe(200);
  expect(response.headers['content-type']).toBe(
    'text/event-stream; charset=utf-8',
  );
  expect(response.headers['cache-control']).toBe('no-cache, no-transform');
  expect(response.headers['x-accel-buffering']).toBe('no');
  const body = response.body;
  expect(body).toMatch(
    /event: meta[\s\S]*event: status[\s\S]*event: text_delta[\s\S]*event: evidence[\s\S]*event: done/,
  );
  expect(body).toContain('Análise inconclusiva.');
  expect(body).toContain('"resolvedModelId":"deterministic-rules-v1"');
  expect(body).toContain('"hasInsufficientEvidence":true');
  expect(query).toHaveBeenLastCalledWith(
    expect.stringContaining('INSERT INTO geo.ai_runs'),
    expect.arrayContaining([
      'deterministic-rules-v1',
      'deterministic_no_llm',
      'succeeded',
      expect.stringContaining(
        'Análise inconclusiva. Área líquida afetada registrada:',
      ),
    ]),
  );
  query.mockResolvedValueOnce({
    rows: [
      {
        id: analysisId,
        conversation_id: id,
        provider_config_id: null,
        operation: 'agent_chat',
        provider_kind: 'local_deterministic',
        model_id: 'alias',
        resolved_model_id: 'resolved',
        mode: 'llm',
        status: 'succeeded',
        latency_ms: 15,
        ttft_ms: 7,
        input_tokens: 10,
        output_tokens: 5,
        total_tokens: 15,
        tool_calls: [{ toolName: 'list_areas', status: 'ok' }],
        error_code: null,
        error_message: null,
        created_at: now,
      },
    ],
  });
  const runs = await app.inject({
    method: 'GET',
    url: `/ai/runs?conversationId=${id}&limit=1`,
  });
  expect(runs.statusCode).toBe(200);
  expect(runs.json()).toMatchObject({
    count: 1,
    items: [
      {
        conversationId: id,
        requestedModelId: 'alias',
        resolvedModelId: 'resolved',
        ttftMs: 7,
        usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
      },
    ],
  });
  expect(query).toHaveBeenLastCalledWith(
    expect.stringContaining('conversation_id = $2'),
    ['local', id, 1],
  );
});
