import { ConfigService } from '@nestjs/config';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MODEL_DISCOVERY_BILLING_NOTICE } from '../src/ai/ai.providers-catalog.js';
import { AiCryptoService } from '../src/ai/ai.crypto.js';
import { AiSsrfGuardService } from '../src/ai/ai.ssrf.js';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';

const id = 'c1308cb1-4159-4db5-b650-7ff925161e06';
const credential = 'test-credential-1234';
const baseUrl = 'http://127.0.0.1:11434/v1';
const route = '/ai/providers';
const configuration = {
  name: 'Local provider',
  providerKind: 'openai_compatible',
  modelId: 'example-model',
  baseUrl,
};
const row = {
  id,
  name: configuration.name,
  provider_kind: configuration.providerKind,
  model_id: configuration.modelId,
  base_url: baseUrl,
  encrypted_api_key: null,
  api_key_preview: null,
  timeout_ms: 1000,
  max_output_tokens: 128,
  is_active: false,
  supports_tool_calling: null,
  last_tested_at: null,
  last_test_status: 'never',
  last_test_error: null,
  last_resolved_model_id: null,
  created_at: new Date(),
  updated_at: new Date(),
  revision: '1',
};

let app: NestFastifyApplication;
const query = vi.fn();
const get = vi.fn((name: string) =>
  name === 'AI_ENCRYPTION_KEY' ? '5'.repeat(64) : undefined,
);

beforeEach(async () => {
  query.mockReset();
  get.mockClear();
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(DatabaseService)
    .useValue({ query })
    .overrideProvider(ConfigService)
    .useValue({ get })
    .compile();
  app = module.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
  );
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterEach(async () => {
  await app.close();
});

it('exposes the catalog locally and blocks remote administration, including forwarded loopback claims', async () => {
  const catalog = await app.inject({
    method: 'GET',
    url: `${route}/catalog`,
    remoteAddress: '::1',
  });
  expect(catalog.statusCode).toBe(200);
  const items: unknown = catalog.json();
  expect(items).toHaveLength(7);
  expect(items).toContainEqual(
    expect.objectContaining({
      kind: 'gemini',
      verificationStatus: 'real_homologated',
      suggestedModels: [
        expect.objectContaining({
          id: 'gemini-3.5-flash',
          lifecycle: 'recommended',
        }),
        expect.objectContaining({
          id: 'gemini-3.5-flash-lite',
          lifecycle: 'stable',
        }),
        expect.objectContaining({
          id: 'gemini-3-flash-preview',
          lifecycle: 'preview',
        }),
        expect.objectContaining({
          id: 'gemini-3.1-pro-preview',
          lifecycle: 'preview',
        }),
        expect.objectContaining({
          id: 'gemini-2.5-flash',
          lifecycle: 'legacy',
        }),
        expect.objectContaining({ id: 'gemini-2.5-pro', lifecycle: 'legacy' }),
      ],
    }),
  );
  expect(items).toContainEqual(
    expect.objectContaining({
      kind: 'openai_compatible',
      requiresCustomBaseUrl: true,
      verificationStatus: 'mock_tested',
    }),
  );
  const remote = await app.inject({
    method: 'POST',
    url: `${route}/deactivate`,
    remoteAddress: '198.51.100.12',
    headers: { 'x-forwarded-for': '127.0.0.1' },
  });
  expect(remote.statusCode).toBe(403);
  expect(remote.body).toContain(
    'AI administration endpoints are restricted to localhost',
  );
  expect(query).not.toHaveBeenCalled();
});

it('rejects extra query/body fields, NUL and unsafe base URLs before touching the database', async () => {
  const requests = [
    { method: 'GET', url: `${route}?unexpected=` },
    {
      method: 'POST',
      url: route,
      payload: { ...configuration, unexpected: true },
    },
    {
      method: 'POST',
      url: route,
      payload: { ...configuration, name: 'hidden\0name' },
    },
    {
      method: 'POST',
      url: route,
      payload: { ...configuration, baseUrl: 'https://169.254.169.254' },
    },
    {
      method: 'POST',
      url: `${route}/${id}/test`,
      payload: { allowFallback: true },
    },
    { method: 'DELETE', url: `${route}/${id}%00` },
  ] as const;
  for (const request of requests) {
    expect((await app.inject(request)).statusCode).toBe(400);
  }
  expect(query).not.toHaveBeenCalled();
});

it('exposes the CRUD and active-mode contract without returning credentials', async () => {
  query.mockResolvedValueOnce({
    rows: [
      { ...row, encrypted_api_key: 'ciphertext', api_key_preview: '••••1234' },
    ],
  });
  const created = await app.inject({
    method: 'POST',
    url: route,
    payload: { ...configuration, apiKey: credential },
  });
  expect(created.statusCode).toBe(201);
  expect(created.json()).toMatchObject({
    id,
    hasApiKey: true,
    apiKeyPreview: '••••1234',
    lastResolvedModelId: null,
  });
  expect(created.body).not.toMatch(
    /ciphertext|encrypted_api_key|"apiKey"|test-credential/,
  );

  query
    .mockResolvedValueOnce({ rows: [row] })
    .mockResolvedValueOnce({ rows: [{ ...row, name: 'Changed' }] });
  const updated = await app.inject({
    method: 'PATCH',
    url: `${route}/${id}`,
    payload: { name: 'Changed' },
  });
  expect(updated.statusCode).toBe(200);
  expect(updated.json()).toMatchObject({ name: 'Changed' });

  query.mockResolvedValueOnce({ rows: [{ ...row, is_active: true }] });
  const activated = await app.inject({
    method: 'POST',
    url: `${route}/${id}/activate`,
  });
  expect(activated.statusCode).toBe(200);
  expect(activated.json()).toMatchObject({ isActive: true });
  query.mockResolvedValueOnce({ rows: [{ ...row, is_active: true }] });
  const activeList = await app.inject({ method: 'GET', url: route });
  expect(activeList.json()).toMatchObject({
    activeMode: 'llm',
    activeProviderId: id,
    encryptionMode: 'env_key',
  });

  query.mockResolvedValueOnce({ rows: [row] });
  const deactivated = await app.inject({
    method: 'POST',
    url: `${route}/deactivate`,
  });
  expect(deactivated.statusCode).toBe(200);
  expect(deactivated.json()).toMatchObject({
    activeMode: 'deterministic_no_llm',
    activeProviderId: null,
  });

  query.mockResolvedValueOnce({ rowCount: 1 });
  const removed = await app.inject({ method: 'DELETE', url: `${route}/${id}` });
  expect(removed.statusCode).toBe(204);
  expect(removed.body).toBe('');
});

it('discovers models and executes the read-only test tool through the real SDK adapter', async () => {
  const ssrf = app.get(AiSsrfGuardService);
  const crypto = app.get(AiCryptoService);
  const saved = { ...row, encrypted_api_key: await crypto.encrypt(credential) };
  const modelsFetch = vi.spyOn(ssrf, 'safeFetch').mockResolvedValue(
    Response.json({
      data: [{ id: 'example-model' }],
    }),
  );
  query.mockResolvedValueOnce({ rows: [saved] });
  const models = await app.inject({
    method: 'POST',
    url: `${route}/${id}/models`,
  });
  expect(models.statusCode).toBe(200);
  expect(models.json()).toMatchObject({
    source: 'live_api',
    models: [{ id: 'example-model', lifecycle: 'stable' }],
    billingNotice: MODEL_DISCOVERY_BILLING_NOTICE,
  });
  expect(
    new Headers(modelsFetch.mock.calls[0][1].headers).get('authorization'),
  ).toBe(`Bearer ${credential}`);

  const transport = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      id: 'completion-1',
      created: 1,
      model: 'example-model-2026',
      choices: [
        {
          index: 0,
          finish_reason: 'tool_calls',
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                id: 'call-1',
                type: 'function',
                function: {
                  name: 'ping_agrorisk_tools',
                  arguments: '{"echo":"agrorisk"}',
                },
              },
            ],
          },
        },
      ],
      usage: { prompt_tokens: 18, completion_tokens: 7, total_tokens: 25 },
    }),
  );
  vi.spyOn(ssrf, 'createPinnedFetch').mockReturnValue(transport);
  query.mockResolvedValueOnce({ rows: [saved] }).mockResolvedValueOnce({
    rows: [
      {
        ...saved,
        supports_tool_calling: true,
        last_test_status: 'passed',
        last_resolved_model_id: 'example-model-2026',
        last_tested_at: new Date(),
      },
    ],
  });

  const result = await app.inject({
    method: 'POST',
    url: `${route}/${id}/test`,
  });
  expect(result.statusCode).toBe(200);
  expect(result.json()).toMatchObject({
    ok: true,
    supportsToolCalling: true,
    modelResponded: true,
    usage: { inputTokens: 18, outputTokens: 7, totalTokens: 25 },
    requestedModelId: 'example-model',
    resolvedModelId: 'example-model-2026',
    provider: {
      lastTestStatus: 'passed',
      hasApiKey: true,
      lastResolvedModelId: 'example-model-2026',
    },
  });
  expect(result.body).not.toContain(credential);
  expect(transport).toHaveBeenCalledTimes(1);
  const [url, init] = transport.mock.calls[0];
  expect(url).toBe(`${baseUrl}/chat/completions`);
  expect(new Headers(init?.headers).get('authorization')).toBe(
    `Bearer ${credential}`,
  );
  expect(init?.body).toEqual(expect.stringContaining('ping_agrorisk_tools'));
  expect(query).toHaveBeenLastCalledWith(
    expect.stringContaining("'connection_test'"),
    expect.arrayContaining([
      true,
      'passed',
      'succeeded',
      18,
      7,
      25,
      'example-model-2026',
    ]),
  );
});

it('sanitizes upstream connection errors and records rate limits', async () => {
  vi.spyOn(app.get(AiSsrfGuardService), 'createPinnedFetch').mockReturnValue(
    vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json({ error: { message: credential } }, { status: 429 }),
      ),
  );
  query.mockResolvedValueOnce({ rows: [row] }).mockResolvedValueOnce({
    rows: [
      {
        ...row,
        supports_tool_calling: false,
        last_test_status: 'failed',
        last_test_error: 'AI provider rate limit exceeded',
      },
    ],
  });
  const result = await app.inject({
    method: 'POST',
    url: `${route}/${id}/test`,
  });
  expect(result.statusCode).toBe(200);
  expect(result.json()).toMatchObject({
    ok: false,
    modelResponded: false,
    supportsToolCalling: false,
    error: 'AI provider rate limit exceeded',
  });
  expect(result.body).not.toContain(credential);
  expect(query).toHaveBeenLastCalledWith(
    expect.stringContaining('INSERT INTO geo.ai_runs'),
    expect.arrayContaining(['rate_limited', 'failed']),
  );
});

it('returns a generic 503 for database failures', async () => {
  query.mockRejectedValueOnce(new Error(credential));
  const result = await app.inject({ method: 'GET', url: route });
  expect(result.statusCode).toBe(503);
  expect(result.json()).toMatchObject({
    message: 'Database service temporarily unavailable',
  });
  expect(result.body).not.toContain(credential);
});

it('patches provider kind and invalidates the previous connection test', async () => {
  const previous = {
    ...row,
    last_resolved_model_id: 'resolved-old',
    last_test_status: 'passed',
    supports_tool_calling: true,
    last_tested_at: new Date(),
  };
  query.mockResolvedValueOnce({ rows: [previous] }).mockResolvedValueOnce({
    rows: [{ ...row, provider_kind: 'ollama', base_url: null }],
  });
  const response = await app.inject({
    method: 'PATCH',
    url: `${route}/${id}`,
    payload: { providerKind: 'ollama' },
  });
  expect(response.statusCode).toBe(200);
  expect(response.json()).toMatchObject({
    providerKind: 'ollama',
    baseUrl: null,
    supportsToolCalling: null,
    lastTestedAt: null,
    lastTestStatus: 'never',
    lastTestError: null,
    lastResolvedModelId: null,
  });
  expect(query).toHaveBeenLastCalledWith(
    expect.stringContaining('provider_kind = $12'),
    [
      'local',
      id,
      row.name,
      row.model_id,
      null,
      null,
      null,
      1000,
      128,
      true,
      '1',
      'ollama',
    ],
  );
});
