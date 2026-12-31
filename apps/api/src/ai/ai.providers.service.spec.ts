import { ConfigService } from '@nestjs/config';
import { expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service.js';
import { AiCryptoService } from './ai.crypto.js';
import { MODEL_DISCOVERY_BILLING_NOTICE } from './ai.providers-catalog.js';
import {
  AiProvidersService,
  sanitizeResolvedModelId,
} from './ai.providers.service.js';
import { AiSsrfGuardService } from './ai.ssrf.js';

const id = 'c1308cb1-4159-4db5-b650-7ff925161e06';
const key = 'secret-provider-key';

async function setup() {
  const query = vi.fn();
  const config = {
    get: vi.fn().mockReturnValue('a'.repeat(64)),
  } as unknown as ConfigService;
  const crypto = new AiCryptoService(config);
  const ssrf = new AiSsrfGuardService();
  const assertSafeUrl = vi
    .spyOn(ssrf, 'assertSafeUrl')
    .mockImplementation(async (url) => new URL(url));
  const service = new AiProvidersService(
    { query } as unknown as DatabaseService,
    crypto,
    ssrf,
  );
  const row = {
    id,
    name: 'Original',
    provider_kind: 'openai',
    model_id: 'gpt-4.1-mini',
    base_url: null,
    encrypted_api_key: await crypto.encrypt(key),
    api_key_preview: crypto.preview(key),
    timeout_ms: 30000,
    max_output_tokens: 2048,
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
  return { service, query, row, ssrf, crypto, assertSafeUrl };
}

it('stores only ciphertext and returns an explicit public view', async () => {
  const { service, query, row, crypto } = await setup();
  query.mockResolvedValue({ rows: [row] });
  const view = await service.create({
    name: row.name,
    providerKind: 'openai',
    modelId: row.model_id,
    apiKey: key,
  });
  const [sql, params] = query.mock.calls[0] as [string, unknown[]];
  expect(sql).not.toContain(key);
  expect(params).not.toContain(key);
  expect(await crypto.decrypt(params[5] as string)).toBe(key);
  expect(view).toMatchObject({ hasApiKey: true, apiKeyPreview: '••••-key' });
  expect(view).not.toHaveProperty('encrypted_api_key');
  expect(view).not.toHaveProperty('apiKey');
});

it('preserves omitted credentials and clears them explicitly', async () => {
  const { service, query, row } = await setup();
  query
    .mockResolvedValueOnce({ rows: [row] })
    .mockResolvedValueOnce({ rows: [{ ...row, name: 'New' }] });
  expect(await service.update(id, { name: 'New' })).toMatchObject({
    name: 'New',
    hasApiKey: true,
  });
  expect(query.mock.calls[1][1]).toContain(row.encrypted_api_key);
  const local = { ...row, provider_kind: 'ollama' };
  query.mockResolvedValueOnce({ rows: [local] }).mockResolvedValueOnce({
    rows: [{ ...local, encrypted_api_key: null, api_key_preview: null }],
  });
  expect(await service.update(id, { clearApiKey: true })).toMatchObject({
    hasApiKey: false,
    apiKeyPreview: null,
  });
  expect(query.mock.calls[3][1]).not.toContain(row.encrypted_api_key);
});

it('retried activation uses a single atomic SQL statement on each attempt', async () => {
  const { service, query, row } = await setup();
  query
    .mockRejectedValueOnce({
      code: '23505',
      constraint: 'ai_provider_configs_one_active_idx',
    })
    .mockResolvedValueOnce({ rows: [{ ...row, is_active: true }] });
  expect(await service.activate(id)).toMatchObject({ isActive: true });
  expect(query).toHaveBeenCalledTimes(2);
  expect(query.mock.calls[0]).toEqual(query.mock.calls[1]);
  expect(query).toHaveBeenLastCalledWith(
    expect.stringContaining('FROM deactivated'),
    ['local', id],
  );
});

it('uses provider-specific discovery headers and filters credential echoes', async () => {
  const { service, query, row, ssrf } = await setup();
  query.mockResolvedValue({
    rows: [
      {
        ...row,
        provider_kind: 'gemini',
        base_url: 'https://google.example/v1beta',
      },
    ],
  });
  const fetch = vi.spyOn(ssrf, 'safeFetch').mockResolvedValue(
    Response.json({
      models: [
        {
          name: 'models/gemini-2.5-flash',
          supportedGenerationMethods: ['generateContent'],
        },
        {
          name: 'models/embedding',
          supportedGenerationMethods: ['embedContent'],
        },
        { name: `models/${key}` },
      ],
    }),
  );
  const result = await service.discoverModels(id);
  expect(result).toMatchObject({
    source: 'live_api',
    models: [{ id: 'gemini-2.5-flash', lifecycle: 'legacy' }],
    billingNotice: MODEL_DISCOVERY_BILLING_NOTICE,
  });
  expect(result.models).toHaveLength(1);
  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe('https://google.example/v1beta/models');
  expect(new Headers(init.headers).get('x-goog-api-key')).toBe(key);
});

it('falls back to catalog models when discovery becomes unsafe and never returns upstream errors', async () => {
  const { service, query, row, ssrf } = await setup();
  query.mockResolvedValue({ rows: [row] });
  vi.spyOn(ssrf, 'assertSafeUrl').mockRejectedValue(new Error(key));
  const result = await service.discoverModels(id);
  expect(result).toMatchObject({
    source: 'catalog_fallback',
    billingNotice: MODEL_DISCOVERY_BILLING_NOTICE,
    models: [{ id: 'gpt-4.1-mini' }, { id: 'gpt-4.1' }, { id: 'gpt-4o-mini' }],
  });
  expect(JSON.stringify(result)).not.toContain(key);
});

it('maps database failures to generic 503 errors', async () => {
  const { service, query } = await setup();
  query.mockRejectedValue(new Error(key));
  await expect(service.list()).rejects.toMatchObject({
    status: 503,
    message: 'Database service temporarily unavailable',
  });
});

it('builds a concrete active model and returns null in deterministic mode', async () => {
  const { service, query, row } = await setup();
  query
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ ...row, is_active: true }] });
  await expect(service.createActiveLanguageModel()).resolves.toBeNull();
  await expect(service.createActiveLanguageModel()).resolves.toMatchObject({
    model: { modelId: 'gpt-4.1-mini' },
    provider: { id, isActive: true },
  });
});

it('requires a new key when switching provider/origin and clears test data on a provider change', async () => {
  const { service, query, row, assertSafeUrl } = await setup();
  const old = {
    ...row,
    base_url: 'https://old.example/v1',
    last_resolved_model_id: 'resolved',
  };
  query.mockResolvedValueOnce({ rows: [old] });
  await expect(
    service.update(id, { providerKind: 'gemini' }),
  ).rejects.toThrow('new API key');

  query.mockResolvedValueOnce({ rows: [old] }).mockResolvedValueOnce({
    rows: [{ ...row, provider_kind: 'gemini' }],
  });
  await expect(
    service.update(id, { providerKind: 'gemini', apiKey: 'new-gemini-key' }),
  ).resolves.toMatchObject({
    providerKind: 'gemini',
    baseUrl: null,
    lastResolvedModelId: null,
  });
  expect(assertSafeUrl).toHaveBeenCalledWith(
    'https://generativelanguage.googleapis.com/v1beta',
    false,
  );
  const [sql, params] = query.mock.calls[2] as [string, unknown[]];
  expect(params).toEqual([
    'local',
    id,
    row.name,
    row.model_id,
    null,
    expect.any(String),
    expect.any(String),
    30000,
    2048,
    true,
    '1',
    'gemini',
  ]);
  for (const column of [
    'supports_tool_calling',
    'last_tested_at',
    'last_test_status',
    'last_test_error',
    'last_resolved_model_id',
  ]) {
    expect(sql).toContain(`${column} = CASE WHEN $10 THEN`);
  }
  query.mockResolvedValue({ rows: [old] });
  await expect(
    service.update(id, { providerKind: 'openai_compatible' }),
  ).rejects.toMatchObject({ status: 400, message: 'Base URL is required' });
  await expect(
    service.update(id, { providerKind: 'gemini', clearApiKey: true }),
  ).rejects.toMatchObject({ status: 400, message: 'API key is required' });
});

it('filters model IDs containing credential echoes and control characters', () => {
  expect(sanitizeResolvedModelId('  version-2026  ')).toBe('version-2026');
  for (const invalid of [
    null,
    '',
    'x'.repeat(161),
    'model\0',
    'model\n',
    `prefix-${key}`,
  ]) {
    expect(sanitizeResolvedModelId(invalid, key)).toBeNull();
  }
});

it('holds a credential split across streamed chunks', async () => {
  const { service, query, row } = await setup();
  query.mockResolvedValue({ rows: [{ ...row, is_active: true }] });
  const runtime = await service.getActiveProviderRuntime(
    new AbortController().signal,
  );
  const first = runtime?.redactDelta('Olá secret-pro');
  expect(first).toEqual({ text: 'Olá ', pending: 'secret-pro' });
  expect(runtime?.redactDelta(`${first?.pending}vider-key!`)).toEqual({
    text: '[redacted]!',
    pending: '',
  });
});
