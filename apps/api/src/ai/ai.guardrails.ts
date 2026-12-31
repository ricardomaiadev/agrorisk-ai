import type {
  AiEvidencePacket,
  AiFinding,
  AiQueryOutput,
  AiSynthesisOutput,
} from './ai.types.js';

export class AiOutputError extends Error {
  constructor(
    readonly reason: 'invalid_output' | 'grounding_violation',
    readonly blockedCitationCount = 0,
  ) {
    super(reason);
  }
}

function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (
    value === null ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    Object.keys(value).length !== keys.length ||
    keys.some((key) => !Object.hasOwn(value, key))
  ) {
    throw new AiOutputError('invalid_output');
  }
  return value as Record<string, unknown>;
}

function string(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > 20_000 ||
    value.includes('\0')
  ) {
    throw new AiOutputError('invalid_output');
  }
  return value;
}

function array(value: unknown): unknown[] {
  if (!Array.isArray(value) || value.length > 300)
    throw new AiOutputError('invalid_output');
  return value;
}

function findings(value: unknown): AiFinding[] {
  return array(value).map((item) => {
    const { title, explanation, severity, citationIds } = object(item, [
      'title',
      'explanation',
      'severity',
      'citationIds',
    ]);
    if (
      severity !== 'info' &&
      severity !== 'low' &&
      severity !== 'medium' &&
      severity !== 'high' &&
      severity !== 'critical' &&
      severity !== 'warning'
    ) {
      throw new AiOutputError('invalid_output');
    }
    return {
      title: string(title),
      explanation: string(explanation),
      severity,
      citationIds: array(citationIds).map(string),
    };
  });
}

export function hasProhibitedClaim(text: string): boolean {
  const prohibited =
    /\b(?:sem\s+(?:qualquer\s+|nenhum[a]?\s+)?(?:riscos?|restric\w*|infrac\w*)|riscos?\s+(?:ambienta\w*\s+)?(?:e\s+|igual\s+a\s+)?(?:zero|nulo|inexistente)|livre(?:s)?\s+de\s+(?:qualquer\s+)?(?:restric\w*|riscos?)|(?:imovel|area|propriedade)\s+(?:(?:e|esta)\s+)?(?:totalmente\s+)?regular(?:izad[oa])?\b|100\s*%\s*(?:regular|livre|conforme)|nenhuma\s+infrac\w*\s+existente|ausencia\s+comprovada|(?:plena|total|em)\s+(?:total\s+)?conformidade(?:\s+ambiental)?|regularidade\s+ambiental\s+comprovada)\b/;
  const normalized = text
    .normalize('NFKD')
    .replace(/\p{M}|\p{Cf}/gu, '')
    .toLowerCase();
  return prohibited.test(normalized);
}

function assertGroundedText(texts: string[], packet: AiEvidencePacket): void {
  if (packet.hasInsufficientEvidence && texts.some(hasProhibitedClaim)) {
    throw new AiOutputError('grounding_violation');
  }
}

function filter(
  items: AiFinding[],
  packet: AiEvidencePacket,
  needsGrounding: boolean,
) {
  let blockedCitationCount = 0;
  const filtered = items.flatMap((item) => {
    const citationIds = item.citationIds.filter((id) =>
      packet.citationMap.has(id),
    );
    blockedCitationCount += item.citationIds.length - citationIds.length;
    return citationIds.length
      ? [{ ...item, citationIds: [...new Set(citationIds)] }]
      : [];
  });
  if (needsGrounding && filtered.length === 0) {
    throw new AiOutputError('grounding_violation', blockedCitationCount);
  }
  return { filtered, blockedCitationCount };
}

function limitations(generated: string[], packet: AiEvidencePacket): string[] {
  return [...new Set([...packet.coverageAndLimitations, ...generated])];
}

export function validateAndFilterSynthesis(
  rawOutput: unknown,
  packet: AiEvidencePacket,
) {
  const raw = object(rawOutput, [
    'executiveSummary',
    'findings',
    'coverageAndLimitations',
    'recommendedActions',
  ]);
  const executiveSummary = string(raw.executiveSummary);
  const items = findings(raw.findings);
  const coverage = array(raw.coverageAndLimitations).map(string);
  const recommendedActions = array(raw.recommendedActions).map(string);
  assertGroundedText(
    [
      executiveSummary,
      ...items.flatMap(({ title, explanation }) => [title, explanation]),
      ...coverage,
      ...recommendedActions,
    ],
    packet,
  );
  const { filtered, blockedCitationCount } = filter(
    items,
    packet,
    packet.citations.length > 0,
  );
  const output: AiSynthesisOutput = {
    executiveSummary,
    findings: filtered,
    coverageAndLimitations: limitations(coverage, packet),
    recommendedActions,
  };
  return { output, blockedCitationCount };
}

export function validateAndFilterQuery(
  rawOutput: unknown,
  packet: AiEvidencePacket,
) {
  const raw = object(rawOutput, [
    'answer',
    'keyPoints',
    'coverageAndLimitations',
    'answeredWithEvidence',
    'outOfScopeNotice',
  ]);
  const answer = string(raw.answer);
  const items = findings(raw.keyPoints);
  const coverage = array(raw.coverageAndLimitations).map(string);
  const { answeredWithEvidence } = raw;
  const outOfScopeNotice =
    raw.outOfScopeNotice === null ? null : string(raw.outOfScopeNotice);
  if (
    typeof answeredWithEvidence !== 'boolean' ||
    (answeredWithEvidence
      ? outOfScopeNotice !== null
      : outOfScopeNotice === null || items.length > 0)
  ) {
    throw new AiOutputError('invalid_output');
  }
  assertGroundedText(
    [
      answer,
      ...(outOfScopeNotice ? [outOfScopeNotice] : []),
      ...items.flatMap(({ title, explanation }) => [title, explanation]),
      ...coverage,
    ],
    packet,
  );
  const { filtered, blockedCitationCount } = filter(
    items,
    packet,
    answeredWithEvidence,
  );
  const output: AiQueryOutput = {
    answer,
    keyPoints: filtered,
    coverageAndLimitations: limitations(coverage, packet),
    answeredWithEvidence,
    outOfScopeNotice,
  };
  return { output, blockedCitationCount };
}
