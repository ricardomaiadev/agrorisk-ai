import { expect, it } from 'vitest';
import {
  assertNoProviderParams,
  parseCreateProvider,
  parseProviderId,
  parseUpdateProvider,
} from './ai.providers.validation.js';

const body = { name: ' Local ', modelId: 'llama3.2', providerKind: 'ollama' };

it('accepts the API bounds and trims configuration strings', () => {
  expect(
    parseCreateProvider({
      ...body,
      timeoutMs: 1000,
      maxOutputTokens: 16384,
      apiKey: null,
    }),
  ).toMatchObject({ name: 'Local', timeoutMs: 1000, maxOutputTokens: 16384 });
  expect(parseUpdateProvider({ clearApiKey: true })).toEqual({
    clearApiKey: true,
  });
  expect(parseProviderId('c1308cb1-4159-4db5-b650-7ff925161e06')).toBe(
    'c1308cb1-4159-4db5-b650-7ff925161e06',
  );
  expect(() => assertNoProviderParams({}, {})).not.toThrow();
});

it.each([
  { extra: true },
  { name: '\0name' },
  { modelId: 'model\0' },
  { apiKey: 'key\0' },
  { baseUrl: 'http://localhost\0' },
  { timeoutMs: 999 },
  { timeoutMs: 120001 },
  { timeoutMs: '1000' },
  { maxOutputTokens: 127 },
  { maxOutputTokens: 16385 },
  { maxOutputTokens: 128.1 },
  { providerKind: 'openai_compatible' },
  { providerKind: 'openai', apiKey: ' ' },
  { providerKind: 'gemini', apiKey: null },
])('rejects invalid create input %o', (fields) => {
  expect(() => parseCreateProvider({ ...body, ...fields })).toThrow();
});

it('rejects contradictory or unknown updates, query params, unexpected bodies and malformed IDs', () => {
  expect(() =>
    parseUpdateProvider({ apiKey: 'key', clearApiKey: true }),
  ).toThrow();
  expect(parseUpdateProvider({ providerKind: 'openai' })).toEqual({
    providerKind: 'openai',
  });
  expect(() => parseUpdateProvider({ providerKind: 'unknown' })).toThrow();
  expect(() => parseUpdateProvider({})).toThrow();
  expect(() => assertNoProviderParams({ extra: '\0' })).toThrow(
    'Unexpected query',
  );
  expect(() => assertNoProviderParams({}, null)).toThrow(
    'Unexpected request body',
  );
  expect(() =>
    parseProviderId('c1308cb1-4159-4db5-b650-7ff925161e06\0'),
  ).toThrow();
});
