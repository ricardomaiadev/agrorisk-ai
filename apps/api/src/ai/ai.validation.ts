import { BadRequestException } from '@nestjs/common';
import { parseAreaId } from '../areas/areas.validation.js';
import type {
  AiGuidedIntentMeta,
  AiQueryRequest,
  AiSynthesisRequest,
} from './ai.types.js';

export const guidedIntents: AiGuidedIntentMeta[] = [
  {
    intent: 'explain_score',
    label: 'Explicar pontuação',
    description: 'Mostra os fatores e o bônus da metodologia.',
    requiresQuestion: false,
    requiresCompareId: false,
  },
  {
    intent: 'largest_overlaps',
    label: 'Maiores sobreposições',
    description: 'Lista as maiores evidências recortadas na área.',
    requiresQuestion: false,
    requiresCompareId: false,
  },
  {
    intent: 'coverage_gaps',
    label: 'Lacunas de cobertura',
    description: 'Detalha limitações da análise por camada.',
    requiresQuestion: false,
    requiresCompareId: false,
  },
  {
    intent: 'data_lineage',
    label: 'Linhagem dos dados',
    description: 'Identifica fontes, edições e metodologia.',
    requiresQuestion: false,
    requiresCompareId: false,
  },
  {
    intent: 'compare_changes',
    label: 'Comparar análises',
    description: 'Resume as diferenças em relação à análise base.',
    requiresQuestion: false,
    requiresCompareId: true,
  },
  {
    intent: 'custom',
    label: 'Pergunta livre',
    description: 'Responde perguntas sobre as evidências da análise.',
    requiresQuestion: true,
    requiresCompareId: false,
  },
];

export function assertEmptyAiQuery(query: Record<string, unknown>): void {
  if (Object.keys(query).length > 0) {
    throw new BadRequestException(
      'AI endpoints do not accept query parameters',
    );
  }
}

function parseObject(
  body: unknown,
  allowedKeys: string[],
): Record<string, unknown> {
  if (
    body === null ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(body))
  ) {
    throw new BadRequestException('AI request body must be an object');
  }
  for (const [key, value] of Object.entries(body)) {
    if (
      !allowedKeys.includes(key) ||
      (typeof value === 'string' && value.includes('\0'))
    ) {
      throw new BadRequestException('Invalid AI request field');
    }
  }
  return body as Record<string, unknown>;
}

function readBase(body: Record<string, unknown>): AiSynthesisRequest {
  if (typeof body.analysisId !== 'string') {
    throw new BadRequestException('analysisId must be a UUID');
  }
  if (
    Object.hasOwn(body, 'allowFallback') &&
    typeof body.allowFallback !== 'boolean'
  ) {
    throw new BadRequestException('allowFallback must be a boolean');
  }
  return {
    analysisId: parseAreaId(body.analysisId).toLowerCase(),
    allowFallback: body.allowFallback !== false,
  };
}

export function parseAiSynthesisBody(body: unknown): AiSynthesisRequest {
  return readBase(parseObject(body, ['analysisId', 'allowFallback']));
}

export function parseAiQueryBody(body: unknown): AiQueryRequest {
  const fields = parseObject(body, [
    'analysisId',
    'allowFallback',
    'intent',
    'question',
    'compareWithAnalysisId',
  ]);
  const base = readBase(fields);
  const meta = guidedIntents.find(({ intent }) => intent === fields.intent);
  if (!meta) throw new BadRequestException('Invalid AI intent');

  const result: AiQueryRequest = { ...base, intent: meta.intent };
  if (meta.requiresQuestion) {
    const question =
      typeof fields.question === 'string' ? fields.question.trim() : '';
    if (question.length < 3 || question.length > 400) {
      throw new BadRequestException(
        'question must contain 3 to 400 characters',
      );
    }
    result.question = question;
  } else if (Object.hasOwn(fields, 'question')) {
    throw new BadRequestException('question is only allowed for custom intent');
  }

  if (meta.requiresCompareId) {
    if (typeof fields.compareWithAnalysisId !== 'string') {
      throw new BadRequestException('compareWithAnalysisId must be a UUID');
    }
    result.compareWithAnalysisId = parseAreaId(
      fields.compareWithAnalysisId,
    ).toLowerCase();
    if (result.compareWithAnalysisId === base.analysisId) {
      throw new BadRequestException(
        'compareWithAnalysisId must differ from analysisId',
      );
    }
  } else if (Object.hasOwn(fields, 'compareWithAnalysisId')) {
    throw new BadRequestException(
      'compareWithAnalysisId is only allowed for compare_changes',
    );
  }
  return result;
}
