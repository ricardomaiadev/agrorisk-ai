import { APICallError, simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { expect, it, vi } from 'vitest';
import {
  analysisId,
  areaId,
  partialAnalysis,
} from '../../test/fixtures/ai-analysis.js';
import type { AreasService } from '../areas/areas.service.js';
import type { DatasetsService } from '../datasets/datasets.service.js';
import type { LayersService } from '../layers/layers.service.js';
import type { MunicipalitiesService } from '../municipalities/municipalities.service.js';
import type { ReportsService } from '../reports/reports.service.js';
import type { RiskService } from '../risk/risk.service.js';
import { AiAgentService } from './ai.agent.service.js';
import type { AiConversationsService } from './ai.conversations.service.js';
import type { AiProvidersService } from './ai.providers.service.js';
import { AiDomainToolsRegistry } from './ai.tools.js';

const conversationId = 'abcdef03-1111-4111-8111-111111111111';
const key = 'secret-for-test';
const usage = {
  inputTokens: {
    total: 8,
    noCache: 8,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 3, text: 3, reasoning: undefined },
};

function setup(model?: MockLanguageModelV4, timeoutMs = 1000) {
  const sanitizeError = (value: string) => value.replaceAll(key, '[redacted]');
  const getActiveProviderRuntime = vi.fn().mockResolvedValue(
    model
      ? {
          model,
          sanitizeError,
          redactDelta: (value: string) => ({
            text: sanitizeError(value),
            pending: '',
          }),
          provider: {
            id: 'provider',
            providerKind: 'openrouter',
            name: 'Test',
            modelId: 'alias',
            maxOutputTokens: 1000,
            timeoutMs,
          },
        }
      : null,
  );
  const findOne = vi.fn().mockResolvedValue(partialAnalysis);
  const reports = { findOne } as unknown as ReportsService;
  const appendUser = vi
    .fn()
    .mockResolvedValue({ id: 'user-message', content: 'Como está a área?' });
  const complete = vi.fn().mockResolvedValue('assistant-message');
  const recordFailure = vi.fn().mockResolvedValue(undefined);
  const service = new AiAgentService(
    {
      find: vi.fn().mockResolvedValue({
        id: conversationId,
        activeAreaId: areaId,
        activeAnalysisId: analysisId,
      }),
      contextWindow: vi
        .fn()
        .mockResolvedValue([{ role: 'user', content: 'Histórico' }]),
      appendUser,
      complete,
      recordFailure,
    } as unknown as AiConversationsService,
    { getActiveProviderRuntime } as unknown as AiProvidersService,
    new AiDomainToolsRegistry(
      {} as AreasService,
      {} as MunicipalitiesService,
      {} as LayersService,
      {} as RiskService,
      reports,
      {} as DatasetsService,
    ),
    reports,
  );
  return {
    service,
    getActiveProviderRuntime,
    findOne,
    appendUser,
    complete,
    recordFailure,
  };
}

it('uses the real SDK for multiple mocked model steps and corrects claims unsupported by coverage', async () => {
  const model = new MockLanguageModelV4({
    doStream: [
      {
        stream: simulateReadableStream({
          chunks: [
            {
              type: 'tool-call',
              toolCallId: 'read',
              toolName: 'get_risk_analysis',
              input: JSON.stringify({ analysisId }),
            },
            {
              type: 'finish',
              finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
              usage,
            },
          ],
        }),
      },
      {
        stream: simulateReadableStream({
          chunks: [
            { type: 'response-metadata', modelId: 'resolved-2026' },
            { type: 'text-start', id: 'answer' },
            { type: 'text-delta', id: 'answer', delta: 'A área está ' },
            { type: 'text-delta', id: 'answer', delta: 'totalmente regular.' },
            { type: 'text-end', id: 'answer' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage,
            },
          ],
        }),
      },
    ],
  });
  const { service, complete, findOne } = setup(model);
  const { signal } = new AbortController();
  const emit = vi.fn();
  const turn = await service.prepare(
    conversationId,
    { content: 'Como está a área?' },
    signal,
  );
  await service.run(turn, signal, emit);
  expect(model.doStreamCalls).toHaveLength(2);
  expect(model.doStreamCalls[0]).toMatchObject({
    providerOptions: { openrouter: { provider: { allow_fallbacks: false } } },
    maxOutputTokens: 1000,
  });
  expect(JSON.stringify(model.doStreamCalls[1].prompt)).toContain(
    'Cobertura parcial.',
  );
  expect(findOne).toHaveBeenCalledWith(analysisId);
  expect(emit).toHaveBeenCalledWith('tool_start', {
    toolCallId: 'read',
    toolName: 'get_risk_analysis',
    inputSummary: 'analysisId',
  });
  expect(emit).toHaveBeenCalledWith(
    'tool_result',
    expect.objectContaining({ status: 'ok', durationMs: expect.any(Number) }),
  );
  expect(emit).toHaveBeenCalledWith('text_delta', {
    delta: expect.stringContaining('Correção:'),
  });
  expect(emit).toHaveBeenLastCalledWith(
    'done',
    expect.objectContaining({
      assistantMessageId: 'assistant-message',
      requestedModelId: 'alias',
      resolvedModelId: 'resolved-2026',
      hasInsufficientEvidence: true,
      ttftMs: expect.any(Number),
      usage: { inputTokens: 16, outputTokens: 6, totalTokens: 22 },
    }),
  );
  expect(complete).toHaveBeenCalledWith(
    expect.objectContaining({ status: 'succeeded' }),
    expect.stringContaining('Correção:'),
    expect.objectContaining({ activeAnalysisId: analysisId }),
    analysisId,
    analysisId,
  );
});

it('requires an active provider by default and bypasses it only in explicit deterministic mode', async () => {
  const { service, appendUser, getActiveProviderRuntime, complete } = setup();
  const { signal } = new AbortController();
  await expect(
    service.prepare(conversationId, { content: 'Olá' }, signal),
  ).rejects.toMatchObject({ status: 409 });
  expect(appendUser).not.toHaveBeenCalled();
  getActiveProviderRuntime.mockClear();
  const turn = await service.prepare(
    conversationId,
    { content: 'Olá', mode: 'deterministic_no_llm' },
    signal,
  );
  await service.run(turn, signal, vi.fn());
  expect(getActiveProviderRuntime).not.toHaveBeenCalled();
  expect(complete).toHaveBeenCalledWith(
    expect.objectContaining({
      mode: 'deterministic_no_llm',
      providerKind: 'local_deterministic',
      requestedModelId: 'deterministic-rules-v1',
      resolvedModelId: 'deterministic-rules-v1',
    }),
    expect.stringContaining('Análise inconclusiva.'),
    expect.anything(),
    analysisId,
    analysisId,
  );
});

it('records upstream rate limits with safe SSE and persisted errors', async () => {
  const model = new MockLanguageModelV4({
    doStream: () =>
      Promise.reject(
        new APICallError({
          message: key,
          url: 'https://provider.test',
          requestBodyValues: {},
          statusCode: 429,
        }),
      ),
  });
  const { service, complete, recordFailure } = setup(model);
  const { signal } = new AbortController();
  const emit = vi.fn();
  const turn = await service.prepare(
    conversationId,
    { content: 'Olá' },
    signal,
  );
  await service.run(turn, signal, emit);
  expect(complete).not.toHaveBeenCalled();
  expect(recordFailure).toHaveBeenCalledWith(
    expect.objectContaining({
      status: 'rate_limited',
      errorCode: 'rate_limited',
    }),
  );
  expect(emit).toHaveBeenLastCalledWith(
    'error',
    expect.objectContaining({ code: 'rate_limited' }),
  );
  expect(
    JSON.stringify([emit.mock.calls, recordFailure.mock.calls]),
  ).not.toContain(key);
});

it('records a provider timeout and closes the turn with an error event', async () => {
  const model = new MockLanguageModelV4({
    doStream: ({ abortSignal }) =>
      new Promise((_resolve, reject) => {
        abortSignal?.addEventListener(
          'abort',
          () => reject(abortSignal.reason),
          { once: true },
        );
      }),
  });
  const { service, complete, recordFailure } = setup(model, 25);
  const { signal } = new AbortController();
  const emit = vi.fn();
  const turn = await service.prepare(
    conversationId,
    { content: 'Olá' },
    signal,
  );
  await service.run(turn, signal, emit);
  expect(complete).not.toHaveBeenCalled();
  expect(recordFailure).toHaveBeenCalledWith(
    expect.objectContaining({ status: 'timeout', errorCode: 'timeout' }),
  );
  expect(emit).toHaveBeenLastCalledWith(
    'error',
    expect.objectContaining({ code: 'timeout' }),
  );
});
