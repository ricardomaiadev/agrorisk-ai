import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  assertEmptyAiQuery,
  parseAiQueryBody,
  parseAiSynthesisBody,
} from './ai.validation.js';

const analysisId = 'abcdef01-1111-4111-8111-111111111111';
const baseId = 'abcdef02-1111-4111-8111-111111111111';

describe('AI request validation', () => {
  it('normalizes UUIDs and question text and defaults fallback to true', () => {
    expect(
      parseAiSynthesisBody({ analysisId: analysisId.toUpperCase() }),
    ).toEqual({ analysisId, allowFallback: true });
    expect(
      parseAiQueryBody({
        analysisId,
        intent: 'custom',
        question: '  Qual o score? ',
        allowFallback: false,
      }),
    ).toEqual({
      analysisId,
      intent: 'custom',
      question: 'Qual o score?',
      allowFallback: false,
    });
    expect(
      parseAiQueryBody({
        analysisId,
        intent: 'compare_changes',
        compareWithAnalysisId: baseId,
      }),
    ).toMatchObject({ compareWithAnalysisId: baseId });
  });

  it.each([
    null,
    [],
    'body',
    {},
    { analysisId: 'invalido' },
    { analysisId: analysisId + '\0' },
    { analysisId, allowFallback: 'false' },
    { analysisId, '\0': true },
    { analysisId, extra: true },
  ])('rejects invalid synthesis body %#', (body) => {
    expect(() => parseAiSynthesisBody(body)).toThrow(BadRequestException);
  });

  it.each([
    { intent: 'custom' },
    { intent: 'custom', question: '  pq ' },
    { intent: 'custom', question: 'score\0' },
    { intent: 'custom', question: 'a'.repeat(401) },
    { intent: 'custom', question: 'score', extra: true },
    { intent: 'explain_score', question: null },
    { intent: 'compare_changes' },
    {
      intent: 'compare_changes',
      compareWithAnalysisId: analysisId.toUpperCase(),
    },
    { intent: 'coverage_gaps', compareWithAnalysisId: baseId },
    { intent: 'unknown' },
  ])('rejects invalid query body %#', (body) => {
    expect(() => parseAiQueryBody({ analysisId, ...body })).toThrow(
      BadRequestException,
    );
  });

  it('accepts only an empty query string', () => {
    expect(() => assertEmptyAiQuery({})).not.toThrow();
    expect(() => assertEmptyAiQuery({ '\0': '' })).toThrow(BadRequestException);
  });
});
