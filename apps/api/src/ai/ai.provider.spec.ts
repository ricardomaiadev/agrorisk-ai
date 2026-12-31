import {
  GatewayTimeoutException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiProvider } from './ai.provider.js';
import type { AiConfig } from './ai.config.js';
import type { AiCitation, AiEvidencePacket } from './ai.types.js';

const config: AiConfig = {
  provider: 'openai_compatible',
  model: 'llama3.1',
  baseUrl: 'https://model.test/v1',
  apiKey: 'internal-test-secret',
  rateLimitPerMin: 30,
  timeoutMs: 1000,
};
const citation: AiCitation = {
  id: 'analysis:abcdef01',
  kind: 'analysis',
  label: 'Resumo da análise',
  excerpt: 'Análise parcial.',
  bbox: null,
  evidenceId: null,
  layerId: null,
};
const packet: AiEvidencePacket = {
  analysis: {
    target: { areaHa: 10, carCode: 'PRIVATE-CAR', areaName: 'PRIVATE-AREA' },
    summary: {
      headline: 'Cobertura parcial.',
      totalAffectedAreaHa: 0,
      score: null,
    },
  } as AiEvidencePacket['analysis'],
  citations: [citation],
  citationMap: new Map([[citation.id, citation]]),
  hasInsufficientEvidence: true,
  coverageAndLimitations: ['Cobertura parcial.'],
};
const output = {
  executiveSummary: 'As fontes avaliadas têm cobertura parcial.',
  findings: [
    {
      title: 'Cobertura',
      explanation: 'A fonte foi avaliada parcialmente.',
      severity: 'warning',
      citationIds: [citation.id, 'inventada'],
    },
  ],
  coverageAndLimitations: [],
  recommendedActions: ['Consulte as fontes oficiais.'],
};

afterEach(() => vi.unstubAllGlobals());

describe('OpenAI-compatible provider', () => {
  it('sends a grounded JSON request and filters invented citations', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        Response.json({
          choices: [{ message: { content: JSON.stringify(output) } }],
        }),
      );
    vi.stubGlobal('fetch', fetch);
    const result = await new AiProvider(config).synthesize(packet, true);
    expect(result).toMatchObject({
      provider: { mode: 'llm', fallbackReason: null },
      blockedCitationCount: 1,
    });
    expect(result.output.findings[0].citationIds).toEqual([citation.id]);
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://model.test/v1/chat/completions');
    expect(init).toMatchObject({
      method: 'POST',
      headers: { Authorization: 'Bearer internal-test-secret' },
      signal: expect.any(AbortSignal),
    });
    expect(JSON.parse(init.body as string)).toMatchObject({
      temperature: 0,
      max_tokens: 1200,
      response_format: { type: 'json_object' },
    });
    expect(init.body).not.toContain('PRIVATE-CAR');
    expect(init.body).not.toContain('PRIVATE-AREA');
    expect(init.body).not.toContain(config.apiKey);
  });

  it.each(['TimeoutError', 'AbortError'])(
    'classifies %s and honors allowFallback',
    async (name) => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockRejectedValue(new DOMException('internal error', name)),
      );
      const provider = new AiProvider(config);
      await expect(provider.synthesize(packet, true)).resolves.toMatchObject({
        provider: { mode: 'llm_fallback', fallbackReason: 'timeout' },
      });
      await expect(provider.synthesize(packet, false)).rejects.toBeInstanceOf(
        GatewayTimeoutException,
      );
    },
  );

  it('classifies unavailable and malformed upstream responses', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockRejectedValueOnce(new TypeError('network disconnected'))
      .mockResolvedValueOnce(
        Response.json({ choices: [{ message: { content: 'não é JSON' } }] }),
      )
      .mockResolvedValueOnce(
        Response.json({ choices: [{ message: { content: '{}' } }] }),
      );
    vi.stubGlobal('fetch', fetch);
    const provider = new AiProvider(config);
    await expect(provider.synthesize(packet, false)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(provider.synthesize(packet, true)).resolves.toMatchObject({
      provider: { fallbackReason: 'provider_unavailable' },
    });
    for (let i = 0; i < 2; i++) {
      await expect(provider.synthesize(packet, true)).resolves.toMatchObject({
        provider: { fallbackReason: 'invalid_output' },
      });
    }
  });

  it('bypasses the external provider for unsupported custom questions', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const provider = new AiProvider(config);
    for (const question of [
      'Qual a produtividade dessa área?',
      'Qual é a distância até a capital?',
    ]) {
      await expect(
        provider.query(packet, {
          analysisId: 'abcdef01',
          intent: 'custom',
          allowFallback: false,
          question,
        }),
      ).resolves.toMatchObject({
        provider: { mode: 'deterministic' },
        output: { answeredWithEvidence: false },
      });
    }
    expect(fetch).not.toHaveBeenCalled();
  });
});
