import type { LayerId } from '../layers/layers.catalog.js';
import { riskMethodology, type RiskSeverity } from './risk.methodology.js';

export type RiskCompleteness = 'complete' | 'partial' | 'insufficient';
export type RiskLayerStatus =
  'evaluated' | 'unavailable' | 'outside_coverage' | 'bbox_too_large';
type LayerSeverity = Exclude<RiskSeverity, 'inconclusive'>;

interface LayerCompleteness {
  status: RiskLayerStatus;
  coverageStatus: 'full' | 'partial' | 'outside_coverage';
  truncated: boolean;
  invalidGeometriesSkipped: number;
}

interface LayerScoreInput {
  overlapAreaHa: number;
  overlapPct: number;
  intersectedFeatureCount: number;
  hasProtecaoIntegral: boolean;
}

export interface RiskScoreFactor {
  code: string;
  layerId: LayerId | null;
  label: string;
  points: number;
  rationale: string;
}

export function normalizeRiskText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

export function scoreLayer(
  layerId: LayerId,
  {
    overlapAreaHa,
    overlapPct,
    intersectedFeatureCount,
    hasProtecaoIntegral,
  }: LayerScoreInput,
): { points: number; layerSeverity: LayerSeverity } {
  if (overlapAreaHa <= 0) return { points: 0, layerSeverity: 'none' };
  switch (layerId) {
    case 'icmbio_embargos':
      return {
        points: Math.min(50, 35 + Math.min(15, Math.round(overlapPct * 0.3))),
        layerSeverity:
          overlapPct >= 10 || overlapAreaHa >= 50 ? 'critical' : 'high',
      };
    case 'icmbio_ucs_federais':
      if (hasProtecaoIntegral) {
        return {
          points: Math.min(
            45,
            30 + Math.min(15, Math.round(overlapPct * 0.25)),
          ),
          layerSeverity:
            overlapPct >= 10 || overlapAreaHa >= 100 ? 'critical' : 'high',
        };
      }
      return {
        points: Math.min(30, 15 + Math.min(15, Math.round(overlapPct * 0.2))),
        layerSeverity:
          overlapPct >= 25 ? 'high' : overlapPct >= 5 ? 'medium' : 'low',
      };
    case 'inpe_deter_amz':
      return {
        points: Math.min(
          35,
          15 +
            Math.min(15, Math.round(overlapPct * 0.3)) +
            (intersectedFeatureCount >= 3 ? 5 : 0),
        ),
        layerSeverity:
          overlapPct >= 10 || intersectedFeatureCount >= 5
            ? 'high'
            : overlapPct >= 1 || intersectedFeatureCount >= 2
              ? 'medium'
              : 'low',
      };
  }
}

export function computeCompleteness(
  layers: readonly LayerCompleteness[],
): RiskCompleteness {
  const evaluatedCount = layers.filter(
    (layer) => layer.status === 'evaluated',
  ).length;
  if (evaluatedCount === 0) return 'insufficient';
  if (
    layers.every(
      (layer) =>
        layer.status === 'evaluated' &&
        layer.coverageStatus === 'full' &&
        !layer.truncated &&
        layer.invalidGeometriesSkipped === 0,
    )
  )
    return 'complete';
  return 'partial';
}

export function scoreFactor(
  {
    layerId,
    layerName,
    points,
    overlapPct,
    intersectedFeatureCount,
  }: {
    layerId: LayerId;
    layerName: string;
    points: number;
    overlapPct: number;
    intersectedFeatureCount: number;
  },
  hasProtecaoIntegral: boolean,
): RiskScoreFactor {
  let rule: string;
  switch (layerId) {
    case 'icmbio_embargos':
      rule = 'Base de 35 pontos e adicional proporcional de até 15 pontos.';
      break;
    case 'icmbio_ucs_federais':
      rule = hasProtecaoIntegral
        ? 'Proteção Integral: base de 30 pontos e adicional proporcional de até 15 pontos.'
        : 'Uso Sustentável ou grupo não informado: base de 15 pontos e adicional proporcional de até 15 pontos.';
      break;
    case 'inpe_deter_amz':
      rule = `Base de 15 pontos e adicional proporcional de até 15 pontos. Foram identificados ${intersectedFeatureCount} alertas distintos, com bônus de ${intersectedFeatureCount >= 3 ? 5 : 0} pontos por recorrência.`;
      break;
  }
  const percent = overlapPct.toLocaleString('pt-BR', {
    maximumFractionDigits: 2,
  });
  return {
    code: layerId,
    layerId,
    label: layerName,
    points,
    rationale: `Sobreposição líquida de ${percent}% da área analisada. ${rule}`,
  };
}

export function aggregateRisk(
  completeness: RiskCompleteness,
  layerFactors: readonly RiskScoreFactor[],
): {
  score: number | null;
  severity: RiskSeverity;
  headline: string;
  confidenceNote: string | null;
  scoreBreakdown: RiskScoreFactor[];
} {
  const scoreBreakdown = [...layerFactors];
  if (layerFactors.length === 0 && completeness !== 'complete') {
    return {
      score: null,
      severity: 'inconclusive',
      headline: 'Análise inconclusiva',
      confidenceNote:
        'A avaliação das camadas solicitadas ficou incompleta. Os dados disponíveis não permitem confirmar a ausência de ocorrências.',
      scoreBreakdown,
    };
  }

  if (new Set(layerFactors.map((factor) => factor.layerId)).size >= 2) {
    scoreBreakdown.push({
      code: 'multi_layer_overlap',
      layerId: null,
      label: 'Risco composto (múltiplas camadas)',
      points: riskMethodology.multiLayerBonus,
      rationale:
        'Duas ou mais camadas distintas apresentam sobreposição com a área analisada.',
    });
  }

  const score = Math.min(
    riskMethodology.maxScore,
    scoreBreakdown.reduce((sum, { points }) => sum + points, 0),
  );
  const band = riskMethodology.severityBands.find(
    ({ minScore, maxScore }) =>
      minScore !== null &&
      maxScore !== null &&
      score >= minScore &&
      score <= maxScore,
  )!;
  return {
    score,
    severity: band.severity,
    headline:
      score === 0
        ? band.label
        : `Risco socioambiental: ${band.label.toLowerCase()}`,
    confidenceNote:
      completeness === 'partial'
        ? 'A pontuação considera as sobreposições confirmadas. O risco real pode ser superior devido às lacunas na avaliação.'
        : null,
    scoreBreakdown,
  };
}
