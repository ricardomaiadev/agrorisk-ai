import { ConfigService } from '@nestjs/config';
import { NotFoundException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ReportsService,
  RiskAnalysisRecord,
} from '../reports/reports.service.js';
import { readAiConfig, type AiConfig } from './ai.config.js';
import { AiProvider } from './ai.provider.js';
import { AiRateLimiter } from './ai.rate-limit.js';
import { AiService } from './ai.service.js';

const config: AiConfig = {
  provider: 'local_deterministic',
  model: 'agrorisk-grounded-v1',
  rateLimitPerMin: 2,
  timeoutMs: 15000,
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('AI service', () => {
  it('returns only referenced citations and forwards missing reports', async () => {
    const record = {
      id: 'abcdef01-1111-4111-8111-111111111111',
      methodologyVersion: '1.0.0',
      target: { areaHa: 1 },
      summary: {
        score: 0,
        severity: 'none',
        completeness: 'complete',
        totalAffectedAreaHa: 0,
        headline: 'Análise concluída.',
      },
      evidences: { features: [] },
      layers: [],
      scoreBreakdown: [],
      datasetEditions: [],
    } as unknown as RiskAnalysisRecord;
    const findOne = vi
      .fn()
      .mockResolvedValueOnce(record)
      .mockRejectedValueOnce(new NotFoundException());
    const service = new AiService(
      { findOne } as unknown as ReportsService,
      new AiProvider(config),
      new AiRateLimiter(config),
      config,
    );
    const result = await service.synthesize({
      analysisId: record.id,
      allowFallback: true,
    });
    expect(result.grounding).toMatchObject({
      grounded: true,
      evidencePacketCount: 2,
      citedCount: 1,
      hasInsufficientEvidence: false,
    });
    expect(result.citations.map(({ id }) => id)).toEqual(['analysis:abcdef01']);
    await expect(
      service.synthesize({ analysisId: record.id, allowFallback: true }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findOne).toHaveBeenCalledWith(record.id);
  });

  it('expires each request individually after 60 seconds', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const limit = new AiRateLimiter(config);
    expect(limit.consume()).toEqual({
      allowed: true,
      remaining: 1,
      resetInSeconds: 60,
    });
    vi.setSystemTime(40_000);
    expect(limit.consume()).toEqual({
      allowed: true,
      remaining: 0,
      resetInSeconds: 20,
    });
    vi.setSystemTime(59_999);
    expect(limit.consume()).toEqual({
      allowed: false,
      remaining: 0,
      resetInSeconds: 1,
    });
    vi.setSystemTime(60_000);
    expect(limit.getStatus()).toEqual({
      allowed: true,
      remaining: 1,
      resetInSeconds: 40,
    });
    vi.setSystemTime(100_000);
    expect(limit.getStatus()).toEqual({
      allowed: true,
      remaining: 2,
      resetInSeconds: 0,
    });
  });

  it('reads defaults and validated overrides from ConfigService', () => {
    for (const key of [
      'AI_PROVIDER',
      'AI_MODEL',
      'AI_TIMEOUT_MS',
      'AI_RATE_LIMIT_PER_MIN',
    ]) {
      vi.stubEnv(key, '');
    }
    expect(readAiConfig(new ConfigService())).toMatchObject({
      ...config,
      rateLimitPerMin: 30,
    });
    expect(
      readAiConfig(
        new ConfigService({
          AI_PROVIDER: 'openai_compatible',
          AI_BASE_URL: 'https://model.test/v1///',
          AI_TIMEOUT_MS: '1000',
          AI_RATE_LIMIT_PER_MIN: '300',
        }),
      ),
    ).toMatchObject({
      provider: 'openai_compatible',
      baseUrl: 'https://model.test/v1',
      model: 'llama3.1',
      timeoutMs: 1000,
      rateLimitPerMin: 300,
    });
    expect(() =>
      readAiConfig(
        new ConfigService({
          AI_PROVIDER: 'openai_compatible',
          AI_BASE_URL: 'http://model.test/v1',
        }),
      ),
    ).toThrow('Invalid AI_BASE_URL configuration');
    expect(() =>
      readAiConfig(new ConfigService({ AI_TIMEOUT_MS: '999' })),
    ).toThrow('Invalid AI_TIMEOUT_MS');
    expect(() =>
      readAiConfig(
        new ConfigService({
          AI_PROVIDER: 'openai_compatible',
          AI_BASE_URL: 'ftp://secret@model.test',
        }),
      ),
    ).toThrow('Invalid AI_BASE_URL configuration');
  });
});
