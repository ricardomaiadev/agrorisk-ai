import { riskMethodology } from '../risk/risk.methodology.js';
import type { RiskEvidenceProperties } from '../risk/risk.service.js';
import type { RiskAnalysisRecord } from './reports.service.js';
import type { ReportFormat } from './reports.validation.js';

const csvHeader = [
  'row_type',
  'analysis_id',
  'analyzed_at',
  'target_name',
  'target_area_ha',
  'risk_score',
  'risk_severity',
  'completeness',
  'layer_id',
  'layer_name',
  'layer_status',
  'coverage_status',
  'layer_overlap_area_ha',
  'layer_overlap_pct',
  'evidence_id',
  'evidence_title',
  'evidence_status',
  'reference_date',
  'evidence_overlap_area_ha',
  'evidence_overlap_pct',
  'feature_area_ha',
  'layer_message',
];

function startsWithCsvFormulaTrigger(text: string): boolean {
  if (text.length === 0) return false;
  const first = text.charCodeAt(0);
  if (first === 0x09 || first === 0x0d) return true;
  let index = 0;
  while (index < text.length) {
    const code = text.charCodeAt(index);
    if (code <= 0x20 || /\s/u.test(text[index])) {
      index++;
      continue;
    }
    return code === 0x3d || code === 0x2b || code === 0x2d || code === 0x40;
  }
  return false;
}

function csvCell(value: string | number | null | undefined): string {
  if (value == null) return '';
  let text = String(value);
  if (typeof value === 'string' && startsWithCsvFormulaTrigger(text)) {
    text = "'" + text;
  }
  return /[",\r\n]/u.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function csvReport(analysis: RiskAnalysisRecord): string {
  const { summary, target } = analysis;
  const evidencesByLayer = new Map<string, RiskEvidenceProperties[]>();
  for (const { properties } of analysis.evidences.features) {
    const evidences = evidencesByLayer.get(properties.layerId) ?? [];
    evidences.push(properties);
    evidencesByLayer.set(properties.layerId, evidences);
  }

  const rows = [csvHeader.join(',')];
  for (const layer of analysis.layers) {
    const evidences = evidencesByLayer.get(layer.layerId) ?? [undefined];
    for (const evidence of evidences) {
      rows.push(
        [
          evidence ? 'evidence' : 'layer_summary',
          analysis.id,
          analysis.analyzedAt,
          target.areaName,
          target.areaHa,
          summary.score,
          summary.severity,
          summary.completeness,
          layer.layerId,
          layer.layerName,
          layer.status,
          layer.coverageStatus,
          layer.overlapAreaHa,
          layer.overlapPct,
          evidence?.evidenceId,
          evidence?.title,
          evidence?.status,
          evidence?.referenceDate,
          evidence?.overlapAreaHa,
          evidence?.overlapPct,
          evidence?.featureAreaHa,
          layer.message,
        ]
          .map(csvCell)
          .join(','),
      );
    }
  }
  return '\uFEFF' + rows.join('\r\n') + '\r\n';
}

function markdownCell(value: string | number | null): string {
  if (value === null) return '—';
  return String(value)
    .replace(/\r\n?|\n/gu, ' ')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/[\\|`*_[\]]/gu, '\\$&');
}

function markdownTable(
  headers: string[],
  rows: (string | number | null)[][],
): string {
  const lines = [
    headers,
    headers.map(() => '---'),
    ...rows.map((row) => row.map(markdownCell)),
  ];
  return lines.map((row) => `| ${row.join(' | ')} |`).join('\n');
}

function markdownReport(
  analysis: RiskAnalysisRecord,
  generatedAt: string,
): string {
  const { target, summary } = analysis;
  const sections = [
    '# Relatório de risco socioambiental',
    '## Metadados',
    [
      `- Análise: ${analysis.id}`,
      `- Data da análise: ${analysis.analyzedAt}`,
      `- Geração do relatório: ${generatedAt}`,
      `- Metodologia: ${markdownCell(analysis.methodologyVersion)}`,
      `- Alvo: ${markdownCell(target.areaName)} (${target.mode === 'area' ? 'área cadastrada' : 'geometria enviada'})`,
      `- Área cadastrada (ID): ${markdownCell(target.areaId)}`,
      `- Origem: ${markdownCell(target.origin)}`,
      `- Código CAR: ${markdownCell(target.carCode)}`,
      `- Área (ha): ${target.areaHa}`,
      `- Envelope [oeste, sul, leste, norte]: ${target.bbox.join(', ')}`,
      `- Hash da geometria (SHA-256): ${analysis.geometryHash}`,
    ].join('\n'),
    '## Resumo executivo',
    markdownCell(summary.headline),
    [
      `- Pontuação: ${markdownCell(summary.score)}`,
      `- Severidade: ${markdownCell(summary.severity)}`,
      `- Completude: ${markdownCell(summary.completeness)}`,
      `- Camadas avaliadas: ${summary.evaluatedLayerCount} de ${summary.requestedLayerCount}`,
      `- Camadas com sobreposições: ${summary.layersWithOverlaps}`,
      `- Evidências: ${summary.totalEvidenceCount}`,
      `- Área afetada: ${summary.totalAffectedAreaHa} ha (${summary.totalAffectedPct}%)`,
      ...(summary.confidenceNote === null
        ? []
        : [`- Confiança: ${markdownCell(summary.confidenceNote)}`]),
    ].join('\n'),
    '## Composição da pontuação',
    markdownTable(
      ['Fator', 'Camada', 'Pontos', 'Justificativa'],
      analysis.scoreBreakdown.map((factor) => [
        factor.label,
        factor.layerId,
        factor.points,
        factor.rationale,
      ]),
    ),
    '## Camadas',
    markdownTable(
      [
        'Camada',
        'Situação',
        'Cobertura',
        'Sobreposição (ha)',
        'Sobreposição (%)',
        'Evidências',
        'Observação',
      ],
      analysis.layers.map((layer) => [
        layer.layerName,
        layer.status,
        layer.coverageStatus,
        layer.overlapAreaHa,
        layer.overlapPct,
        layer.intersectedFeatureCount,
        layer.message,
      ]),
    ),
    '## Evidências',
    markdownTable(
      [
        'ID',
        'Camada',
        'Título',
        'Situação',
        'Data de referência',
        'Sobreposição (ha)',
        'Sobreposição (%)',
        'Área da feição (ha)',
      ],
      analysis.evidences.features.map(({ properties: p }) => [
        p.evidenceId,
        p.layerShortName,
        p.title,
        p.status,
        p.referenceDate,
        p.overlapAreaHa,
        p.overlapPct,
        p.featureAreaHa,
      ]),
    ),
    '## Edições dos dados',
    markdownTable(
      [
        'Conjunto de dados',
        'Escopo',
        'Edição',
        'Acesso',
        'Situação',
        'Fonte',
        'URL',
        'Checksum',
        'Atualização',
      ],
      analysis.datasetEditions.map((edition) => [
        edition.datasetKey,
        edition.scopeKey,
        edition.edition,
        edition.accessMode,
        edition.status,
        edition.sourceName,
        edition.sourceUrl,
        edition.sourceChecksum,
        edition.updatedAt,
      ]),
    ),
    '## Cobertura e LGPD',
    'A análise está limitada à cobertura territorial, à disponibilidade das fontes e ao recorte consultado. Sem cobertura suficiente, a ausência de evidências não confirma a ausência de ocorrências.',
    'Os atributos públicos das camadas WFS são sanitizados para omitir dados pessoais sujeitos à LGPD (ex.: CPF/CNPJ e nomes de titulares de embargos). O nome informado para a área de interesse e o eventual código CAR são mantidos para rastreabilidade do usuário e devem ser revisados antes de compartilhamento externo.',
  ];
  return sections.join('\n\n') + '\n';
}

export function formatRiskReport(
  analysis: RiskAnalysisRecord,
  format: ReportFormat,
  generatedAt = new Date().toISOString(),
): { contentType: string; content: string } {
  switch (format) {
    case 'csv':
      return {
        contentType: 'text/csv; charset=utf-8',
        content: csvReport(analysis),
      };
    case 'md':
      return {
        contentType: 'text/markdown; charset=utf-8',
        content: markdownReport(analysis, generatedAt),
      };
    case 'json':
      return {
        contentType: 'application/json; charset=utf-8',
        content: JSON.stringify({
          schemaVersion: '1.0.0',
          generatedAt,
          methodology: riskMethodology,
          analysis,
        }),
      };
  }
}
