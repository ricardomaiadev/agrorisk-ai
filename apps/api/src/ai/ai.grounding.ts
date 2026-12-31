import type { RiskAnalysisResponse } from '../risk/risk.service.js';
import type { RiskComparisonResponse } from '../reports/reports.compare.js';
import type { RiskAnalysisRecord } from '../reports/reports.service.js';
import { riskMethodology } from '../risk/risk.methodology.js';
import type { AiCitation, AiEvidencePacket } from './ai.types.js';

export const insufficientEvidenceNotice =
  'Atenção: ausência de evidências nesta análise não comprova ausência de ocorrências. Consulte as fontes oficiais para verificar as lacunas de cobertura.';

function insufficient(analysis: RiskAnalysisResponse): boolean {
  return (
    analysis.summary.completeness !== 'complete' ||
    analysis.summary.severity === 'inconclusive'
  );
}

const coverageStatuses: Record<string, string> = {
  unavailable: 'fonte indisponível',
  outside_coverage: 'fora da cobertura territorial',
  bbox_too_large: 'extensão da área excede o limite de consulta',
  partial: 'cobertura parcial',
};

export function layerLimitations(
  layer: RiskAnalysisRecord['layers'][number],
): string[] {
  const reasons = new Set(
    [layer.status, layer.coverageStatus].flatMap((status) =>
      Object.hasOwn(coverageStatuses, status) ? [coverageStatuses[status]] : [],
    ),
  );
  if (layer.truncated) reasons.add('consulta truncada');
  if (layer.invalidGeometriesSkipped > 0) {
    reasons.add(
      `geometrias inválidas ignoradas: ${layer.invalidGeometriesSkipped}`,
    );
  }
  if (reasons.size === 0) return [];
  return [
    `${layer.shortName}: ${[...reasons].join(', ')}.`,
    ...(layer.message ? [layer.message] : []),
  ];
}

export function buildCoverageLimitations(
  analysis: RiskAnalysisResponse,
  comparison?: RiskComparisonResponse,
): string[] {
  return [
    ...new Set([
      ...(analysis.summary.confidenceNote
        ? [analysis.summary.confidenceNote]
        : []),
      ...analysis.layers.flatMap(layerLimitations),
      ...(insufficient(analysis) ? [insufficientEvidenceNotice] : []),
      ...(comparison?.warnings ?? []),
    ]),
  ];
}

export const formatAiNumber = new Intl.NumberFormat('pt-BR', {
  maximumFractionDigits: 4,
});

export function editionAccessLabel(
  accessMode: RiskAnalysisRecord['datasetEditions'][number]['accessMode'],
): string {
  return accessMode === 'postgis_reference'
    ? 'referência em PostGIS'
    : 'consulta WFS sob demanda';
}

export function buildEvidencePacket(
  analysis: RiskAnalysisRecord,
  comparison?: RiskComparisonResponse,
): AiEvidencePacket {
  const evidence = buildRiskEvidence(
    analysis,
    analysis.id.slice(0, 8),
    analysis.datasetEditions,
    comparison,
  );
  return { analysis, comparison, ...evidence };
}

export function buildRiskEvidence(
  analysis: RiskAnalysisResponse,
  citationKey: string,
  editions: RiskAnalysisRecord['datasetEditions'] = [],
  comparison?: RiskComparisonResponse,
): Omit<AiEvidencePacket, 'analysis' | 'comparison'> {
  const citationMap = new Map<string, AiCitation>();
  const add = (
    citation: Pick<AiCitation, 'id' | 'kind' | 'label' | 'excerpt'> &
      Partial<Pick<AiCitation, 'layerId' | 'evidenceId' | 'bbox'>>,
  ) =>
    citationMap.set(citation.id, {
      layerId: null,
      evidenceId: null,
      bbox: null,
      ...citation,
    });

  const { summary, target, methodologyVersion } = analysis;
  const method =
    methodologyVersion === riskMethodology.version ? riskMethodology : null;
  const band = method?.severityBands.find(
    ({ severity }) => severity === summary.severity,
  );
  add({
    id: `analysis:${citationKey}`,
    kind: 'analysis',
    label: 'Resumo da análise',
    excerpt: JSON.stringify({
      areaHa: target.areaHa,
      score: summary.score,
      severity: summary.severity,
      completeness: summary.completeness,
      totalAffectedAreaHa: summary.totalAffectedAreaHa,
      headline: summary.headline,
    }),
  });
  add({
    id: `methodology:${methodologyVersion}`,
    kind: 'methodology',
    label: `Metodologia ${methodologyVersion}`,
    excerpt: method
      ? JSON.stringify({
          maxScore: method.maxScore,
          multiLayerBonus: method.multiLayerBonus,
          severityBand: band,
        })
      : 'Os parâmetros desta versão histórica não estão disponíveis.',
  });
  for (const {
    code,
    layerId,
    label,
    points,
    rationale,
  } of analysis.scoreBreakdown) {
    add({
      id: `factor:${code}${layerId ? ':' + layerId : ''}`,
      kind: 'factor',
      label,
      layerId,
      excerpt: `${points} pontos. ${rationale}`,
    });
  }
  for (const layer of analysis.layers) {
    const {
      layerId,
      layerName,
      status,
      coverageStatus,
      intersectedFeatureCount,
      overlapAreaHa,
      overlapPct,
      points,
      message,
      truncated,
      invalidGeometriesSkipped,
    } = layer;
    add({
      id: `layer:${layerId}`,
      kind: 'layer',
      label: layerName,
      layerId,
      excerpt: JSON.stringify({
        status,
        coverageStatus,
        intersectedFeatureCount,
        overlapAreaHa,
        overlapPct,
        points,
        message,
        truncated,
        invalidGeometriesSkipped,
      }),
    });
  }
  const evidence = [...analysis.evidences.features]
    .sort((a, b) => {
      return (
        b.properties.overlapAreaHa - a.properties.overlapAreaHa ||
        (a.properties.evidenceId < b.properties.evidenceId
          ? -1
          : Number(a.properties.evidenceId > b.properties.evidenceId))
      );
    })
    .slice(0, 25);
  for (const { properties, bbox } of evidence) {
    const {
      evidenceId,
      layerId,
      title,
      overlapAreaHa,
      overlapPct,
      layerShortName,
    } = properties;
    add({
      id: `evidence:${evidenceId}`,
      kind: 'evidence',
      label: title,
      evidenceId,
      bbox,
      layerId,
      excerpt: `${layerShortName}: ${formatAiNumber.format(overlapAreaHa)} ha (${formatAiNumber.format(overlapPct)}% da área analisada).`,
    });
  }
  for (const {
    datasetKey,
    scopeKey,
    edition,
    sourceName,
    accessMode,
    status,
    updatedAt,
  } of editions) {
    add({
      id: `edition:${datasetKey}:${scopeKey}:${edition}`,
      kind: 'edition',
      label: `${sourceName} · ${scopeKey} · ${edition}`,
      excerpt: JSON.stringify({ sourceName, accessMode, status, updatedAt }),
    });
  }
  if (comparison) {
    const {
      sameArea,
      geometryChanged,
      areaDeltaHa,
      warnings,
      layerDeltas,
      datasetEditionChanges,
      evidenceDiff,
    } = comparison;
    const { scoreDelta, totalAffectedAreaHaDelta } = comparison.summaryDelta;
    add({
      id: `comparison:${comparison.target.id.slice(0, 8)}:${comparison.base.id.slice(0, 8)}`,
      kind: 'comparison',
      label: 'Comparação entre análises',
      excerpt: JSON.stringify({
        sameArea,
        geometryChanged,
        scoreDelta,
        areaDeltaHa,
        totalAffectedAreaHaDelta,
        warnings,
        layerDeltas: layerDeltas.filter(
          ({ pointsDelta }) => pointsDelta !== null,
        ),
        nonComparableLayers: layerDeltas
          .filter(({ pointsDelta }) => pointsDelta === null)
          .map(({ shortName }) => shortName),
        evidenceDiff: {
          added: evidenceDiff.added.length,
          removed: evidenceDiff.removed.length,
          changed: evidenceDiff.changed.length,
          unchanged: evidenceDiff.unchangedCount,
        },
        datasetEditionChanges,
      }),
    });
  }

  const hasInsufficientEvidence =
    insufficient(analysis) ||
    (comparison !== undefined &&
      (comparison.base.summary.completeness !== 'complete' ||
        comparison.base.summary.severity === 'inconclusive' ||
        comparison.warnings.length > 0));

  return {
    citations: [...citationMap.values()],
    citationMap,
    hasInsufficientEvidence,
    coverageAndLimitations: buildCoverageLimitations(analysis, comparison),
  };
}
