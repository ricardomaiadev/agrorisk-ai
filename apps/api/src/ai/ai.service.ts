import { Inject, Injectable } from '@nestjs/common';
import { ReportsService } from '../reports/reports.service.js';
import { AI_CONFIG, type AiConfig } from './ai.config.js';
import { buildEvidencePacket } from './ai.grounding.js';
import { AiProvider } from './ai.provider.js';
import { AiRateLimiter } from './ai.rate-limit.js';
import type {
  AiEvidencePacket,
  AiFinding,
  AiProviderInfo,
  AiQueryRequest,
  AiQueryResponse,
  AiStatusResponse,
  AiSynthesisRequest,
  AiSynthesisResponse,
} from './ai.types.js';
import { guidedIntents } from './ai.validation.js';

export const disclaimer =
  'Resposta assistiva baseada nos registros desta análise. Consulte as fontes oficiais para confirmar as evidências antes de tomar decisões.';

function metadata(
  packet: AiEvidencePacket,
  findings: AiFinding[],
  provider: AiProviderInfo,
  blockedCitationCount: number,
) {
  const ids = new Set(findings.flatMap(({ citationIds }) => citationIds));
  const citations = packet.citations.filter(({ id }) => ids.has(id));
  return {
    analysisId: packet.analysis.id,
    generatedAt: new Date().toISOString(),
    provider,
    citations,
    grounding: {
      grounded: citations.length > 0,
      evidencePacketCount: packet.citations.length,
      citedCount: citations.length,
      blockedCitationCount,
      hasInsufficientEvidence: packet.hasInsufficientEvidence,
      disclaimer,
    },
  };
}

@Injectable()
export class AiService {
  constructor(
    @Inject(ReportsService) private readonly reports: ReportsService,
    @Inject(AiProvider) private readonly provider: AiProvider,
    @Inject(AiRateLimiter) private readonly rateLimiter: AiRateLimiter,
    @Inject(AI_CONFIG) private readonly config: AiConfig,
  ) {}

  status(): AiStatusResponse {
    const { remaining, resetInSeconds } = this.rateLimiter.getStatus();
    return {
      provider: this.config.provider,
      model: this.config.model,
      configuredExternal:
        this.config.provider === 'openai_compatible' &&
        Boolean(this.config.baseUrl),
      timeoutMs: this.config.timeoutMs,
      rateLimit: {
        maxRequestsPerMinute: this.config.rateLimitPerMin,
        remaining,
        resetInSeconds,
      },
      guidedIntents,
    };
  }

  async synthesize(request: AiSynthesisRequest): Promise<AiSynthesisResponse> {
    const analysis = await this.reports.findOne(request.analysisId);
    const packet = buildEvidencePacket(analysis);
    const { output, provider, blockedCitationCount } =
      await this.provider.synthesize(packet, request.allowFallback);
    return {
      ...metadata(packet, output.findings, provider, blockedCitationCount),
      methodologyVersion: analysis.methodologyVersion,
      ...output,
    };
  }

  async query(request: AiQueryRequest): Promise<AiQueryResponse> {
    const analysis = await this.reports.findOne(request.analysisId);
    const comparison =
      request.intent === 'compare_changes' && request.compareWithAnalysisId
        ? await this.reports.compare(
            request.compareWithAnalysisId,
            request.analysisId,
          )
        : undefined;
    const packet = buildEvidencePacket(analysis, comparison);
    const { output, provider, blockedCitationCount } =
      await this.provider.query(packet, request);
    return {
      ...metadata(packet, output.keyPoints, provider, blockedCitationCount),
      intent: request.intent,
      question: request.question ?? null,
      compareWithAnalysisId: request.compareWithAnalysisId ?? null,
      ...output,
    };
  }
}
