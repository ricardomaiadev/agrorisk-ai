import { describe, expect, it } from 'vitest';
import {
  answerQueryDeterministically,
  detectOutOfScopeQuestion,
  synthesizeDeterministically,
} from './ai.synthesizer.js';
import type { AiCitation, AiEvidencePacket } from './ai.types.js';

const citations: AiCitation[] = [
  {
    id: 'analysis:target',
    kind: 'analysis',
    label: 'Análise',
    excerpt: 'Análise inconclusiva.',
    bbox: null,
    evidenceId: null,
    layerId: null,
  },
  ...Array.from({ length: 7 }, (_, i): AiCitation => ({
    id: `evidence:${i}`,
    kind: 'evidence',
    label: `Evidência ${i}`,
    excerpt: '1 ha (10% da área).',
    bbox: null,
    layerId: 'icmbio_embargos',
    evidenceId: String(i),
  })),
];
const packet: AiEvidencePacket = {
  analysis: {
    methodologyVersion: '1.0.0',
    target: { areaHa: 10 },
    summary: {
      score: null,
      headline: 'Análise inconclusiva.',
      totalAffectedAreaHa: 1,
    },
  } as AiEvidencePacket['analysis'],
  citations,
  citationMap: new Map(citations.map((citation) => [citation.id, citation])),
  hasInsufficientEvidence: true,
  coverageAndLimitations: ['Limitação da fonte.'],
};

describe('deterministic AI', () => {
  it.each([
    'Previsão do tempo',
    'preço da soja',
    'Quem é o titular?',
    'Parecer jurídico definitivo',
  ])('identifies unsupported topics (%s)', (question) =>
    expect(detectOutOfScopeQuestion(question)).toBeTruthy(),
  );

  it('does not speculate on a custom question with no supported topic', () => {
    expect(
      answerQueryDeterministically(
        packet,
        'custom',
        'Qual a distância até a capital?',
      ),
    ).toMatchObject({
      answeredWithEvidence: false,
      outOfScopeNotice: expect.any(String),
      keyPoints: [],
    });
  });

  it('routes an overlap question to the five largest evidence citations', () => {
    const result = answerQueryDeterministically(
      packet,
      'custom',
      'Quais foram as maiores sobreposições?',
    );
    expect(result.answeredWithEvidence).toBe(true);
    expect(result.keyPoints.map(({ citationIds }) => citationIds[0])).toEqual([
      'evidence:0',
      'evidence:1',
      'evidence:2',
      'evidence:3',
      'evidence:4',
    ]);
    expect(result.keyPoints[0].explanation).toContain('1 ha (10%');
  });

  it('explains an inconclusive score and preserves citation and coverage guarantees in synthesis', () => {
    const query = answerQueryDeterministically(packet, 'explain_score');
    expect(query.answer).toContain('pontuação é nula');
    expect(query.answer).toContain('bônus de 10 pontos');
    const synthesis = synthesizeDeterministically(packet);
    expect(synthesis.coverageAndLimitations).toEqual(
      packet.coverageAndLimitations,
    );
    expect(
      synthesis.findings
        .flatMap(({ citationIds }) => citationIds)
        .every((id) => packet.citationMap.has(id)),
    ).toBe(true);
  });
});
