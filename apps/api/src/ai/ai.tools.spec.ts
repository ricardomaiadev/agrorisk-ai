import { expect, it, vi } from 'vitest';
import {
  areaId,
  analysisId,
  partialAnalysis,
} from '../../test/fixtures/ai-analysis.js';
import type { AreasService } from '../areas/areas.service.js';
import type { DatasetsService } from '../datasets/datasets.service.js';
import { layerCatalog } from '../layers/layers.catalog.js';
import type { LayersService } from '../layers/layers.service.js';
import type { MunicipalitiesService } from '../municipalities/municipalities.service.js';
import type { ReportsService } from '../reports/reports.service.js';
import type { RiskService } from '../risk/risk.service.js';
import { AiDomainToolsRegistry, createToolTurnContext } from './ai.tools.js';

function setup() {
  const analyze = vi.fn().mockResolvedValue(partialAnalysis);
  const create = vi.fn().mockResolvedValue(partialAnalysis);
  const getCatalog = vi.fn().mockReturnValue([]);
  const registry = new AiDomainToolsRegistry(
    {} as AreasService,
    {} as MunicipalitiesService,
    { getCatalog } as unknown as LayersService,
    { analyze } as unknown as RiskService,
    { create } as unknown as ReportsService,
    {} as DatasetsService,
  );
  return { registry, analyze, create, getCatalog };
}

it('exposes the eleven strict domain tools for SDK and MCP reuse', () => {
  const { registry } = setup();
  const definitions = registry.getToolDefinitions();
  expect(definitions.map(({ name }) => name)).toEqual([
    'list_areas',
    'get_area_detail',
    'search_municipalities',
    'list_layers',
    'query_layer_features',
    'get_risk_methodology',
    'run_risk_analysis',
    'list_risk_analyses',
    'get_risk_analysis',
    'compare_risk_analyses',
    'get_dataset_lineage_and_quality',
  ]);
  for (const { inputSchema } of definitions) {
    expect(inputSchema.safeParse({ unexpected: 'x' }).success).toBe(false);
  }
});

it.each([
  [false, false],
  [false, true],
  [true, false],
])(
  'requires two independent confirmations with HTTP=%s and tool=%s',
  async (authorization, confirmation) => {
    const { registry, analyze, create } = setup();
    const context = createToolTurnContext(areaId, null, authorization);
    const definition = registry
      .getToolDefinitions()
      .find(({ name }) => name === 'run_risk_analysis')!;
    expect(
      await definition.execute(
        {
          areaId,
          persistSnapshot: true,
          userConfirmedPersistence: confirmation,
        },
        context,
      ),
    ).toMatchObject({
      status: 'confirmation_required',
      requiresPersistenceConfirmation: true,
    });
    expect(context.requiresPersistenceConfirmation).toBe(true);
    expect(create).not.toHaveBeenCalled();
    expect(analyze).not.toHaveBeenCalled();
  },
);

it('persists only when authorized and attaches the recorded evidence', async () => {
  const { registry, create, analyze } = setup();
  const context = createToolTurnContext(areaId, null, true);
  const definition = registry
    .getToolDefinitions()
    .find(({ name }) => name === 'run_risk_analysis')!;
  expect(
    await definition.execute(
      { areaId, persistSnapshot: true, userConfirmedPersistence: true },
      context,
    ),
  ).toMatchObject({
    persistedAnalysisId: analysisId,
    hasInsufficientEvidence: true,
  });
  expect(create).toHaveBeenCalledWith({
    areaId,
    limitPerLayer: null,
    layerIds: layerCatalog.map(({ id }) => id),
  });
  expect(analyze).not.toHaveBeenCalled();
  expect(context.activeAnalysisId).toBe(analysisId);
});

it('keeps stateless analyses out of storage and deduplicates evidence', async () => {
  const { registry, analyze, create } = setup();
  const context = createToolTurnContext(areaId, null);
  const definition = registry
    .getToolDefinitions()
    .find(({ name }) => name === 'run_risk_analysis')!;
  const result = await definition.execute({ areaId }, context);
  await definition.execute({ areaId }, context);
  expect(JSON.stringify(result)).not.toContain('"coordinates"');
  expect(context.evidenceCollector.snapshot()).toMatchObject({
    hasInsufficientEvidence: true,
    citations: [
      { kind: 'analysis', bbox: partialAnalysis.target.bbox },
      { kind: 'methodology' },
    ],
    coverageAndLimitations: ['Cobertura parcial.', expect.any(String)],
  });
  expect(analyze).toHaveBeenCalledTimes(2);
  expect(create).not.toHaveBeenCalled();
});

it('shares the call budget across tools in a turn', async () => {
  const { registry, getCatalog } = setup();
  const context = createToolTurnContext(null, null);
  const tools = registry.toAiSdkTools(context);
  const execute = tools.list_layers.execute!;
  const options = { toolCallId: 'one', messages: [], context: undefined };
  expect(context.maxToolCalls).toBe(8);
  await Promise.all(Array.from({ length: 8 }, () => execute({}, options)));
  expect(await execute({}, options)).toEqual({
    status: 'blocked',
    message: 'Limite de chamadas de ferramentas por turno atingido.',
  });
  expect(getCatalog).toHaveBeenCalledTimes(8);
  expect(context.toolCallCount).toBe(8);
});

it('cites the effective layer query bounds and records coverage when no geometry is returned', async () => {
  const bbox = partialAnalysis.target.bbox;
  const getFeatures = vi.fn().mockResolvedValue({
    queryBbox: bbox,
    features: [],
    metadata: {
      filters: { areaId, bbox: null, limit: 3 },
      count: 0,
      matchedCount: null,
      sourceStatus: 'outside_coverage',
      coverageStatus: 'outside_coverage',
      sourceMessage: 'Camada fora da cobertura.',
      truncated: false,
      invalidGeometriesSkipped: 0,
    },
  });
  const registry = new AiDomainToolsRegistry(
    {} as AreasService,
    {} as MunicipalitiesService,
    { getFeatures } as unknown as LayersService,
    {} as RiskService,
    {} as ReportsService,
    {} as DatasetsService,
  );
  const definition = registry
    .getToolDefinitions()
    .find(({ name }) => name === 'query_layer_features')!;
  const context = createToolTurnContext(areaId, null);
  const result = await definition.execute(
    { layerId: 'icmbio_embargos', limit: 3 },
    context,
  );
  expect(getFeatures).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'icmbio_embargos' }),
    { areaId, bbox: null, limit: 3 },
    true,
  );
  expect(result).toMatchObject({
    bbox,
    items: [],
    coverageAndLimitations: ['Camada fora da cobertura.'],
  });
  expect(context.evidenceCollector.snapshot()).toMatchObject({
    hasInsufficientEvidence: true,
    citations: [{ bbox, layerId: 'icmbio_embargos' }],
  });
});
