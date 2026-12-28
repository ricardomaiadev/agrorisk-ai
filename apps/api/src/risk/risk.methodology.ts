import type { LayerId } from '../layers/layers.catalog.js';

export const RISK_METHODOLOGY_VERSION = '1.0.0';

export type RiskSeverity =
  'none' | 'low' | 'medium' | 'high' | 'critical' | 'inconclusive';

export interface RiskMethodologyResponse {
  version: typeof RISK_METHODOLOGY_VERSION;
  maxScore: 100;
  multiLayerBonus: 10;
  severityBands: {
    severity: RiskSeverity;
    label: string;
    minScore: number | null;
    maxScore: number | null;
    description: string;
  }[];
  layers: { layerId: LayerId; maxPoints: number; summary: string }[];
}

export const riskMethodology: RiskMethodologyResponse = {
  version: RISK_METHODOLOGY_VERSION,
  maxScore: 100,
  multiLayerBonus: 10,
  severityBands: [
    {
      severity: 'none',
      label: 'Sem restrições detectadas',
      minScore: 0,
      maxScore: 0,
      description:
        'Análise completa sem sobreposições nas camadas solicitadas.',
    },
    {
      severity: 'low',
      label: 'Baixo',
      minScore: 1,
      maxScore: 24,
      description: 'As sobreposições confirmadas somam de 1 a 24 pontos.',
    },
    {
      severity: 'medium',
      label: 'Moderado',
      minScore: 25,
      maxScore: 49,
      description: 'As sobreposições confirmadas somam de 25 a 49 pontos.',
    },
    {
      severity: 'high',
      label: 'Alto',
      minScore: 50,
      maxScore: 74,
      description: 'As sobreposições confirmadas somam de 50 a 74 pontos.',
    },
    {
      severity: 'critical',
      label: 'Crítico',
      minScore: 75,
      maxScore: 100,
      description:
        'As sobreposições confirmadas atingem de 75 a 100 pontos após aplicar o teto.',
    },
    {
      severity: 'inconclusive',
      label: 'Inconclusivo',
      minScore: null,
      maxScore: null,
      description:
        'Análise parcial ou insuficiente sem sobreposições confirmadas.',
    },
  ],
  layers: [
    {
      layerId: 'icmbio_ucs_federais',
      maxPoints: 45,
      summary:
        'Sobreposição com UCs federais, com peso maior para Proteção Integral.',
    },
    {
      layerId: 'icmbio_embargos',
      maxPoints: 50,
      summary:
        'Sobreposição com áreas embargadas pelo ICMBio, ponderada pelo percentual afetado da AOI.',
    },
    {
      layerId: 'inpe_deter_amz',
      maxPoints: 35,
      summary:
        'Sobreposição com alertas DETER na Amazônia Legal, com bônus por recorrência de alertas distintos.',
    },
  ],
};
