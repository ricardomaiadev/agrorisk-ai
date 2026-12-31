import { riskMethodology } from '../risk/risk.methodology.js';
import {
  editionAccessLabel,
  formatAiNumber,
  layerLimitations,
} from './ai.grounding.js';
import type {
  AiCitation,
  AiEvidencePacket,
  AiFinding,
  AiGuidedIntent,
  AiQueryOutput,
  AiSynthesisOutput,
} from './ai.types.js';

function normalize(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

const unsupportedQuestion =
  'As evidências disponíveis permitem explicar a pontuação, as sobreposições, a cobertura e a linhagem desta análise. A pergunta não pode ser respondida com esse conjunto de dados.';

export function detectOutOfScopeQuestion(question: string): string | null {
  return /\b(produtividad\w*|safras?|chov\w*|chuvas?|clim\w*|temperaturas?|previsao\s+(?:do\s+)?tempo|solos?|adub\w*|fertiliz\w*|plantad\w*|cultiv\w*|cafe|pastag\w*|gado|precos?|commodit\w*|soja|milho|boi|creditos?|juros?|cpf|cnpj|proprietari\w*|don[oa]s?|titular\w*|enderecos?|parecer\s+juridic\w*|regularidade\s+definitiva)\b/.test(
    normalize(question),
  )
    ? unsupportedQuestion
    : null;
}

function routeQuestion(
  question: string,
): Exclude<AiGuidedIntent, 'custom' | 'compare_changes'> | undefined {
  const normalized = normalize(question);
  if (/\b(scores?|pontos?|pontuac\w*)\b/.test(normalized))
    return 'explain_score';
  if (
    /\b(coberturas?|lacunas?|falt\w*|indispon\w*|parcia\w*|inconclusiv\w*)\b/.test(
      normalized,
    )
  )
    return 'coverage_gaps';
  if (
    /\b(fontes?|edic\w*|linhagens?|ibge|icmbio|inpe|metodolog\w*)\b/.test(
      normalized,
    )
  )
    return 'data_lineage';
  if (
    /\b(embargos?|ucs?|deter|sobreposi\w*|intersec\w*|maior\w*\s+(?:sobreposi\w*|alertas?|embargos?|ucs?|intersec\w*|evidenc\w*))\b/.test(
      normalized,
    )
  )
    return 'largest_overlaps';
}

function finding(
  citation: AiCitation,
  explanation = citation.excerpt,
  severity: AiFinding['severity'] = 'info',
): AiFinding {
  return {
    title: citation.label,
    explanation,
    severity,
    citationIds: [citation.id],
  };
}

export function synthesizeDeterministically(
  packet: AiEvidencePacket,
): AiSynthesisOutput {
  const {
    analysis,
    citations,
    coverageAndLimitations,
    hasInsufficientEvidence,
  } = packet;
  const { summary } = analysis;
  const severity =
    hasInsufficientEvidence || summary.severity === 'inconclusive'
      ? 'warning'
      : summary.severity === 'none'
        ? 'info'
        : summary.severity;
  const headline = summary.headline.trim();
  const formattedHeadline = /[.!?]$/.test(headline)
    ? headline
    : `${headline}.`;
  const executiveSummary = `${formattedHeadline} Área líquida afetada registrada: ${formatAiNumber.format(summary.totalAffectedAreaHa)} ha de ${formatAiNumber.format(analysis.target.areaHa)} ha analisados.`;
  const findings = [
    finding(citations[0], executiveSummary, severity),
    ...citations
      .filter(({ kind }) => kind === 'factor' || kind === 'evidence')
      .slice(0, 8)
      .map((citation) => finding(citation)),
  ];
  return {
    executiveSummary,
    findings,
    coverageAndLimitations,
    recommendedActions: [
      'Revise as evidências recortadas e confirme as ocorrências nas fontes oficiais citadas.',
      ...(hasInsufficientEvidence
        ? [
            'Verifique a cobertura das camadas afetadas e consulte as fontes oficiais antes de tomar decisões.',
          ]
        : []),
    ],
  };
}

export function answerQueryDeterministically(
  packet: AiEvidencePacket,
  intent: AiGuidedIntent,
  question?: string,
): AiQueryOutput {
  const {
    analysis,
    comparison,
    citations,
    citationMap,
    coverageAndLimitations,
  } = packet;
  function answer(answer: string, keyPoints: AiFinding[]): AiQueryOutput {
    return {
      answer,
      keyPoints,
      coverageAndLimitations,
      answeredWithEvidence: true,
      outOfScopeNotice: null,
    };
  }
  function unavailable(notice: string): AiQueryOutput {
    return {
      answer: notice,
      keyPoints: [],
      coverageAndLimitations,
      answeredWithEvidence: false,
      outOfScopeNotice: notice,
    };
  }

  switch (intent) {
    case 'custom': {
      const notice = detectOutOfScopeQuestion(question ?? '');
      const routed = notice ? undefined : routeQuestion(question ?? '');
      return routed
        ? answerQueryDeterministically(packet, routed)
        : unavailable(notice ?? unsupportedQuestion);
    }
    case 'explain_score': {
      const { score } = analysis.summary;
      const method =
        analysis.methodologyVersion === riskMethodology.version
          ? riskMethodology
          : null;
      const scoreText =
        score === null
          ? 'A pontuação é nula: a análise é inconclusiva e a cobertura disponível não permite atribuir uma pontuação sem sobreposições confirmadas.'
          : `A pontuação registrada é de ${score} pontos${method ? ` de um máximo de ${method.maxScore}` : ''}.`;
      const methodText = method
        ? `A metodologia prevê um bônus de ${method.multiLayerBonus} pontos por sobreposições em múltiplas camadas. Os fatores registrados detalham os pontos aplicados.`
        : 'Os parâmetros da versão histórica da metodologia não estão disponíveis.';
      return answer(`${scoreText} ${methodText}`, [
        finding(citations[0], scoreText),
        ...citations
          .filter(({ kind }) => kind === 'methodology' || kind === 'factor')
          .map((citation) =>
            finding(
              citation,
              citation.kind === 'methodology' ? methodText : citation.excerpt,
            ),
          ),
      ]);
    }
    case 'largest_overlaps': {
      const overlaps = citations
        .filter(({ kind }) => kind === 'evidence')
        .slice(0, 5);
      if (!overlaps.length) {
        const message =
          'O snapshot não contém evidências recortadas de sobreposição.';
        return answer(message, [finding(citations[0], message)]);
      }
      return answer(
        `O snapshot registra ${overlaps.length === 1 ? 'a seguinte evidência entre as maiores' : `estas ${overlaps.length} maiores evidências`} de sobreposição recortadas na área analisada.`,
        overlaps.map((citation) => finding(citation)),
      );
    }
    case 'coverage_gaps': {
      const gaps = analysis.layers.flatMap((layer) => {
        const notes = layerLimitations(layer);
        const citation = citationMap.get(`layer:${layer.layerId}`);
        return notes.length && citation
          ? [finding(citation, notes.join(' '), 'warning')]
          : [];
      });
      const message = gaps.length
        ? 'O snapshot registra limitações de cobertura ou de processamento nas camadas listadas.'
        : (coverageAndLimitations[0] ??
          'O snapshot não registra lacunas nas camadas solicitadas.');
      return answer(
        message,
        gaps.length ? gaps : [finding(citations[0], message)],
      );
    }
    case 'data_lineage': {
      const method = citationMap.get(
        `methodology:${analysis.methodologyVersion}`,
      )!;
      const methodText = `A análise aplicou a versão ${analysis.methodologyVersion} da metodologia de risco.`;
      const editions = analysis.datasetEditions.flatMap((edition) => {
        const citation = citationMap.get(
          `edition:${edition.datasetKey}:${edition.scopeKey}:${edition.edition}`,
        );
        if (!citation) return [];
        const status = {
          published: 'publicada',
          verified: 'verificada',
          failed: 'com falha',
        }[edition.status];
        return [
          finding(
            citation,
            `${edition.sourceName}, edição ${edition.edition}, escopo ${edition.scopeKey}, ${editionAccessLabel(edition.accessMode)}, ${status}, atualização em ${edition.updatedAt}.`,
          ),
        ];
      });
      return answer(
        `${methodText} ${editions.length ? 'As edições vinculadas estão detalhadas abaixo.' : 'O snapshot não registra edições vinculadas.'}`,
        [finding(method, methodText), ...editions],
      );
    }
    case 'compare_changes': {
      const citation = citations.find(({ kind }) => kind === 'comparison');
      if (!comparison || !citation)
        return unavailable('A comparação precisa de uma análise base.');
      const { scoreDelta, totalAffectedAreaHaDelta } = comparison.summaryDelta;
      const score =
        scoreDelta === null
          ? 'A diferença de pontuação é nula porque ao menos uma análise é inconclusiva.'
          : `A diferença de pontuação entre destino e base foi de ${formatAiNumber.format(scoreDelta)} pontos.`;
      const message = `${score} A diferença na área do alvo foi de ${formatAiNumber.format(comparison.areaDeltaHa)} ha e a diferença na área líquida afetada foi de ${formatAiNumber.format(totalAffectedAreaHaDelta)} ha.`;
      const { added, removed, changed, unchangedCount } =
        comparison.evidenceDiff;
      const editions = comparison.datasetEditionChanges.map(
        (change) =>
          `${change.datasetKey} (${change.scopeKey}): ${change.baseEdition ?? 'sem edição na base'} → ${change.targetEdition ?? 'sem edição no destino'}`,
      );
      return answer(message, [
        finding(citation, message),
        ...comparison.layerDeltas.map((layer) => ({
          ...finding(
            citation,
            layer.pointsDelta === null
              ? 'Sem delta comparável: a camada não foi avaliada nas duas análises.'
              : `Diferença de ${formatAiNumber.format(layer.pointsDelta)} pontos e ${formatAiNumber.format(layer.overlapAreaHaDelta!)} ha de sobreposição.`,
          ),
          title: layer.shortName,
        })),
        {
          ...finding(
            citation,
            `Nas camadas comparáveis, ${added.length} evidências foram adicionadas, ${removed.length} removidas, ${changed.length} alteradas e ${unchangedCount} permaneceram iguais.`,
          ),
          title: 'Mudanças nas evidências',
        },
        {
          ...finding(
            citation,
            editions.length
              ? editions.join('. ') + '.'
              : 'O snapshot de comparação não registra mudanças nas edições.',
          ),
          title: 'Mudanças nas edições',
        },
      ]);
    }
  }
}
