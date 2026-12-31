import { describe, expect, it } from 'vitest';
import {
  validateAndFilterQuery,
  validateAndFilterSynthesis,
} from './ai.guardrails.js';
import type { AiCitation, AiEvidencePacket } from './ai.types.js';

const citation: AiCitation = {
  id: 'analysis:target',
  label: 'Relatório',
  kind: 'analysis',
  excerpt: 'Análise parcial.',
  bbox: null,
  evidenceId: null,
  layerId: null,
};
const packet = {
  citations: [citation],
  citationMap: new Map([[citation.id, citation]]),
  hasInsufficientEvidence: true,
  coverageAndLimitations: ['Cobertura parcial.'],
} as AiEvidencePacket;
const finding = {
  title: 'Achado',
  explanation: 'Sobreposição registrada.',
  severity: 'info',
  citationIds: [citation.id],
};
const synthesis = {
  executiveSummary: 'Síntese da análise.',
  findings: [finding],
  coverageAndLimitations: [],
  recommendedActions: ['Consulte a fonte oficial.'],
};

describe('AI output guardrails', () => {
  it('deduplicates valid citations and removes an uncited finding while keeping mandatory coverage', () => {
    const result = validateAndFilterSynthesis(
      {
        ...synthesis,
        findings: [
          { ...finding, citationIds: [citation.id, citation.id, 'inventada'] },
          { ...finding, citationIds: ['sem-fonte'] },
        ],
      },
      packet,
    );
    expect(result.blockedCitationCount).toBe(2);
    expect(result.output.findings).toEqual([finding]);
    expect(result.output.coverageAndLimitations).toEqual([
      'Cobertura parcial.',
    ]);
  });

  it('rejects unsupported findings in an otherwise valid output', () => {
    expect(() =>
      validateAndFilterSynthesis(
        {
          ...synthesis,
          findings: [{ ...finding, citationIds: ['inventada'] }],
        },
        packet,
      ),
    ).toThrow(
      expect.objectContaining({
        reason: 'grounding_violation',
        blockedCitationCount: 1,
      }),
    );
  });

  it.each([
    'Sem risco ambiental',
    'IMÓVEL REGULAR',
    '100% regular',
    'livre de restrições',
    'ausência comprovada',
    'totalmente em conformidade',
  ])('blocks claims of regularity in partial analysis (%s)', (text) => {
    expect(() =>
      validateAndFilterSynthesis(
        {
          ...synthesis,
          recommendedActions: [text],
        },
        packet,
      ),
    ).toThrow(expect.objectContaining({ reason: 'grounding_violation' }));
  });

  it('rejects malformed query output and contradictory answer metadata', () => {
    const query = {
      answer: 'Resposta',
      keyPoints: [finding],
      coverageAndLimitations: [],
      answeredWithEvidence: true,
      outOfScopeNotice: null,
    };
    expect(() =>
      validateAndFilterQuery({ ...query, extra: true }, packet),
    ).toThrow('invalid_output');
    expect(() =>
      validateAndFilterQuery({ ...query, answeredWithEvidence: false }, packet),
    ).toThrow('invalid_output');
    expect(() =>
      validateAndFilterQuery(
        { ...query, answer: 'Nenhuma infração existente' },
        packet,
      ),
    ).toThrow('grounding_violation');
    expect(
      validateAndFilterQuery(query, packet).output.coverageAndLimitations,
    ).toEqual(['Cobertura parcial.']);
  });
});
