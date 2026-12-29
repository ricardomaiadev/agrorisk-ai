import type { RiskLayerResult } from '../risk/risk.service.js';
import { formatRiskReport } from './reports.formatters.js';
import type { RiskAnalysisRecord } from './reports.service.js';

const when = '2026-01-02T00:00:00.000Z';
const bbox = [-64, -10, -63, -9] as const;
const layer: RiskLayerResult = {
  layerId: 'icmbio_embargos',
  layerName: '+Embargos',
  shortName: 'Embargos',
  agency: 'ICMBio',
  attribution: 'ICMBio',
  status: 'evaluated',
  coverageStatus: 'full',
  truncated: false,
  matchedCount: 1,
  fetchedFeatureCount: 1,
  intersectedFeatureCount: 1,
  invalidGeometriesSkipped: 0,
  overlapAreaHa: 2,
  overlapPct: 2,
  layerSeverity: 'low',
  points: 4,
  cached: false,
  fetchedAt: when,
  message: '-Mensagem',
};

const analysis: RiskAnalysisRecord = {
  id: 'b436f451-8b59-438b-8a67-5d3257fffeb5',
  createdAt: when,
  analyzedAt: when,
  methodologyVersion: '1.0.0',
  geometryHash: 'a'.repeat(64),
  requestedLayerIds: ['icmbio_embargos', 'icmbio_ucs_federais'],
  target: {
    mode: 'geometry',
    areaId: null,
    areaName: '=1+2',
    origin: null,
    carCode: null,
    areaHa: 100,
    bbox: [...bbox],
  },
  summary: {
    score: 4,
    severity: 'low',
    completeness: 'complete',
    evaluatedLayerCount: 2,
    requestedLayerCount: 2,
    layersWithOverlaps: 1,
    totalEvidenceCount: 1,
    totalAffectedAreaHa: 2,
    totalAffectedPct: 2,
    headline: 'Resumo',
    confidenceNote: null,
  },
  scoreBreakdown: [
    {
      code: 'embargo',
      layerId: 'icmbio_embargos',
      label: 'Embargo',
      points: 4,
      rationale: 'Sobreposição',
    },
  ],
  layers: [
    layer,
    {
      ...layer,
      layerId: 'icmbio_ucs_federais',
      layerName: 'Unidades de Conservação',
      intersectedFeatureCount: 0,
      overlapAreaHa: 0,
      overlapPct: 0,
      message: null,
    },
  ],
  evidences: {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        id: 'evidence',
        bbox: [...bbox],
        geometry: {
          type: 'MultiPolygon',
          coordinates: [
            [
              [
                [-64, -10],
                [-63, -10],
                [-63, -9],
                [-64, -10],
              ],
            ],
          ],
        },
        properties: {
          evidenceId: 'evidence',
          layerId: 'icmbio_embargos',
          layerShortName: 'Embargos',
          featureKey: 'evidence',
          title: '@Título | "texto",\r\nsegunda linha',
          subtitle: null,
          category: null,
          status: '\tativo',
          referenceDate: '\rdata',
          featureAreaHa: 20,
          overlapAreaHa: 2,
          overlapPct: 2,
          attributes: {},
        },
      },
    ],
  },
  datasetEditions: [],
};

describe('formatRiskReport', () => {
  it('writes BOM, RFC 4180 escaping, every formula prefix and a row for the empty layer', () => {
    const { contentType, content } = formatRiskReport(analysis, 'csv');
    expect(contentType).toBe('text/csv; charset=utf-8');
    expect(content.startsWith('\uFEFFrow_type,analysis_id,analyzed_at,')).toBe(
      true,
    );
    expect(content.split('\r\n')[0].split(',')).toHaveLength(22);
    expect(content).toContain(
      `\r\nevidence,${analysis.id},${when},'=1+2,100,4,low,complete,icmbio_embargos,'+Embargos,evaluated,full,2,2,`,
    );
    expect(content).toContain(
      `evidence,"'@Título | ""texto"",\r\nsegunda linha",'\tativo,"'\rdata",2,2,20,'-Mensagem\r\n`,
    );
    expect(content).toContain(
      `\r\nlayer_summary,${analysis.id},${when},'=1+2,100,4,low,complete,icmbio_ucs_federais,Unidades de Conservação,evaluated,full,0,0,,,,,,,,\r\n`,
    );
  });

  it('escapes table delimiters and collapses newlines in Markdown and warns about coverage and LGPD', () => {
    const { contentType, content } = formatRiskReport(analysis, 'md', when);
    expect(contentType).toBe('text/markdown; charset=utf-8');
    expect(content).toContain('@Título \\| "texto", segunda linha');
    expect(content).toContain('## Composição da pontuação');
    expect(content).toContain('| Unidades de Conservação |');
    expect(content).toContain('## Edições dos dados');
    expect(content).toContain('## Cobertura e LGPD');
    expect(content).toContain(
      'ausência de evidências não confirma a ausência de ocorrências',
    );
  });

  it('wraps the saved snapshot with versioned JSON metadata', () => {
    const { contentType, content } = formatRiskReport(analysis, 'json', when);
    expect(contentType).toBe('application/json; charset=utf-8');
    expect(JSON.parse(content)).toEqual({
      schemaVersion: '1.0.0',
      generatedAt: when,
      methodology: expect.objectContaining({ version: '1.0.0' }),
      analysis,
    });
  });
});
