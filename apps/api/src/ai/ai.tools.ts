import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import { AreasService } from '../areas/areas.service.js';
import { DatasetsService } from '../datasets/datasets.service.js';
import {
  parseDatasetRunsQuery,
  parseDatasetsQuery,
} from '../datasets/datasets.validation.js';
import { layerCatalog } from '../layers/layers.catalog.js';
import { LayersService } from '../layers/layers.service.js';
import { parseLayerId } from '../layers/layers.validation.js';
import { parseMunicipalitiesQuery } from '../municipalities/municipalities.query.js';
import { MunicipalitiesService } from '../municipalities/municipalities.service.js';
import { ReportsService } from '../reports/reports.service.js';
import { parseReportsListQuery } from '../reports/reports.validation.js';
import { riskMethodology } from '../risk/risk.methodology.js';
import {
  RiskService,
  type RiskAnalysisResponse,
} from '../risk/risk.service.js';
import { parseRiskAnalyzeBody } from '../risk/risk.validation.js';
import { boundedAiText } from './ai.conversations.validation.js';
import { buildEvidencePacket, buildRiskEvidence } from './ai.grounding.js';
import type { AiCitation, AiEvidencePacket } from './ai.types.js';

export class AiTurnEvidenceCollector {
  private readonly citations = new Map<string, AiCitation>();
  private readonly limitations = new Set<string>();
  hasInsufficientEvidence = false;

  add(
    evidence: Partial<
      Pick<
        AiEvidencePacket,
        'citations' | 'coverageAndLimitations' | 'hasInsufficientEvidence'
      >
    >,
  ): void {
    for (const citation of evidence.citations ?? [])
      this.citations.set(citation.id, citation);
    for (const limitation of evidence.coverageAndLimitations ?? [])
      this.limitations.add(limitation);
    this.hasInsufficientEvidence ||= evidence.hasInsufficientEvidence === true;
  }

  snapshot() {
    return {
      citations: [...this.citations.values()],
      coverageAndLimitations: [...this.limitations],
      hasInsufficientEvidence: this.hasInsufficientEvidence,
    };
  }
}

export interface AiToolTurnContext {
  activeAreaId: string | null;
  activeAnalysisId: string | null;
  readonly allowPersistSnapshot: boolean;
  evidenceCollector: AiTurnEvidenceCollector;
  maxToolCalls: number;
  toolCallCount: number;
  persistedAnalysisId: string | null;
  requiresPersistenceConfirmation: boolean;
}

export function createToolTurnContext(
  activeAreaId: string | null,
  activeAnalysisId: string | null,
  allowPersistSnapshot = false,
): AiToolTurnContext {
  return {
    activeAreaId,
    activeAnalysisId,
    allowPersistSnapshot,
    evidenceCollector: new AiTurnEvidenceCollector(),
    maxToolCalls: 8,
    toolCallCount: 0,
    persistedAnalysisId: null,
    requiresPersistenceConfirmation: false,
  };
}

function define<S extends z.ZodType, Output>(
  name: string,
  description: string,
  inputSchema: S,
  execute: (
    input: z.infer<S>,
    context: AiToolTurnContext,
  ) => Output | Promise<Output>,
) {
  return {
    name,
    description,
    inputSchema,
    async execute(input: unknown, context: AiToolTurnContext) {
      const parsed = inputSchema.safeParse(input);
      if (!parsed.success)
        return {
          status: 'error',
          message: 'Parâmetros inválidos para a ferramenta.',
        };
      try {
        const result = await execute(parsed.data, context);
        // Round-trip validates JSON transport and removes NULs from source text.
        const serialized = JSON.stringify(result, (_key, value: unknown) =>
          typeof value === 'string'
            ? value.replaceAll('\0', '').slice(0, 4000)
            : value,
        );
        if (!serialized || serialized.length > 200_000)
          throw new Error('Invalid tool output');
        return z.json().parse(JSON.parse(serialized));
      } catch (error) {
        return {
          status: 'error',
          message:
            error instanceof NotFoundException
              ? 'Registro solicitado não encontrado.'
              : 'Não foi possível consultar a fonte solicitada.',
        };
      }
    },
  };
}

const uuid = z.uuid();
const layerId = z.enum(layerCatalog.map(({ id }) => id));
const lng = z.number().min(-180).max(180);
const lat = z.number().min(-90).max(90);
const extent = z
  .array(z.number().min(-180).max(180))
  .length(4)
  .describe('[minLng, minLat, maxLng, maxLat] em EPSG:4326')
  .refine(
    ([west, south, east, north]) =>
      south >= -90 &&
      south <= 90 &&
      north >= -90 &&
      north <= 90 &&
      west < east &&
      south < north,
    'bbox must be [minLng, minLat, maxLng, maxLat] with valid ranges and positive span',
  );
const listLimit = z.number().int().min(1).max(20).optional();
const empty = z.strictObject({});

function riskSummary(
  analysis: RiskAnalysisResponse,
  evidence: Pick<
    AiEvidencePacket,
    'citations' | 'coverageAndLimitations' | 'hasInsufficientEvidence'
  >,
) {
  return {
    methodologyVersion: analysis.methodologyVersion,
    analyzedAt: analysis.analyzedAt,
    target: analysis.target,
    summary: analysis.summary,
    ...evidence,
  };
}

function evidenceSummary({
  citations,
  coverageAndLimitations,
  hasInsufficientEvidence,
}: Pick<
  AiEvidencePacket,
  'citations' | 'coverageAndLimitations' | 'hasInsufficientEvidence'
>) {
  return { citations, coverageAndLimitations, hasInsufficientEvidence };
}

@Injectable()
export class AiDomainToolsRegistry {
  constructor(
    @Inject(AreasService) private readonly areas: AreasService,
    @Inject(MunicipalitiesService)
    private readonly municipalities: MunicipalitiesService,
    @Inject(LayersService) private readonly layers: LayersService,
    @Inject(RiskService) private readonly risk: RiskService,
    @Inject(ReportsService) private readonly reports: ReportsService,
    @Inject(DatasetsService) private readonly datasets: DatasetsService,
  ) {}

  getToolDefinitions() {
    return [
      define(
        'list_areas',
        'Lista áreas registradas e seu estado de cobertura.',
        z.strictObject({
          q: boundedAiText(100).optional(),
          origin: z.enum(['drawn', 'imported', 'car_official']).optional(),
        }),
        async ({ q, origin }) => {
          const { features } = await this.areas.findAll({
            q: q ?? null,
            origin: origin ?? null,
            bbox: null,
          });
          return {
            count: features.length,
            items: features.map(
              ({
                id,
                bbox,
                properties: { name, origin, areaHa, coverage },
              }) => ({
                id,
                bbox,
                name,
                origin,
                areaHa,
                coverageStatus: coverage.status,
              }),
            ),
          };
        },
      ),
      define(
        'get_area_detail',
        'Consulta área, municípios e cobertura territorial.',
        z.strictObject({ areaId: uuid }),
        async ({ areaId }, context) => {
          const { bbox, properties } = await this.areas.findById(areaId);
          const { name, areaHa, coverage } = properties;
          const insufficient = coverage.status !== 'full';
          const citation: AiCitation = {
            id: `area:${areaId}`,
            kind: 'analysis',
            label: name,
            excerpt: JSON.stringify({
              areaHa,
              coverageStatus: coverage.status,
            }),
            bbox,
            layerId: null,
            evidenceId: null,
          };
          context.evidenceCollector.add({
            citations: [citation],
            hasInsufficientEvidence: insufficient,
            coverageAndLimitations: insufficient ? [coverage.message] : [],
          });
          return { ...properties, bbox, citation };
        },
      ),
      define(
        'search_municipalities',
        'Busca municípios da referência territorial importada.',
        z.strictObject({
          q: boundedAiText(100).optional(),
          state: z
            .string()
            .regex(/^[a-z]{2}$/iu)
            .optional(),
          point: z.strictObject({ lng, lat }).optional(),
          limit: listLimit,
        }),
        async ({ q, state, point, limit = 20 }, context) => {
          const { features, metadata } = await this.municipalities.findAll(
            parseMunicipalitiesQuery({
              q,
              state,
              lng: point?.lng.toString(),
              lat: point?.lat.toString(),
            }),
          );
          const limitation =
            'A busca considera apenas municípios da referência territorial importada.';
          context.evidenceCollector.add({
            coverageAndLimitations: [limitation],
            hasInsufficientEvidence: features.length === 0,
          });
          return {
            count: features.length,
            sourceYear: metadata.sourceYear,
            limitation,
            items: features
              .slice(0, limit)
              .map(({ bbox, properties }) => ({ ...properties, bbox })),
          };
        },
      ),
      define(
        'list_layers',
        'Lista camadas ambientais, fontes e cobertura.',
        empty,
        () => this.layers.getCatalog(),
      ),
      define(
        'query_layer_features',
        'Consulta ocorrências ambientais por área ou recorte geográfico.',
        z.strictObject({
          layerId,
          areaId: uuid.optional(),
          bbox: extent.optional(),
          limit: z.number().int().min(1).max(25).optional(),
        }),
        async ({ layerId, areaId, bbox, limit }, context) => {
          const selectedArea = areaId ?? context.activeAreaId;
          if (!selectedArea && !bbox)
            return {
              status: 'error',
              message: 'Informe uma área ou recorte geográfico.',
            };
          const layer = parseLayerId(layerId);
          let result;
          try {
            result = await this.layers.getFeatures(
              layer,
              {
                areaId: areaId ?? (bbox ? null : selectedArea),
                bbox: bbox ? ([bbox[0], bbox[1], bbox[2], bbox[3]] as [number, number, number, number]) : null,
                limit: limit ?? Math.min(25, layer.defaultLimit),
              },
              true,
            );
          } catch (error) {
            if (!(error instanceof NotFoundException)) {
              context.evidenceCollector.add({
                hasInsufficientEvidence: true,
                coverageAndLimitations: [
                  `${layer.name}: consulta à fonte indisponível.`,
                ],
              });
            }
            throw error;
          }
          const { metadata } = result;
          const bounds = result.bbox ?? result.queryBbox ?? null;
          const limitations = [
            ...(metadata.sourceMessage ? [metadata.sourceMessage] : []),
            ...(metadata.truncated
              ? [`${layer.name}: consulta truncada.`]
              : []),
            ...(metadata.invalidGeometriesSkipped
              ? [
                  `${layer.name}: ${metadata.invalidGeometriesSkipped} geometrias inválidas ignoradas.`,
                ]
              : []),
          ];
          const citation: AiCitation = {
            id: `query:${layerId}:${JSON.stringify([metadata.filters, bounds])}`,
            kind: 'layer',
            layerId,
            bbox: bounds,
            evidenceId: null,
            label: layer.name,
            excerpt: JSON.stringify({
              count: metadata.count,
              matchedCount: metadata.matchedCount,
              coverageStatus: metadata.coverageStatus,
              sourceStatus: metadata.sourceStatus,
            }),
          };
          context.evidenceCollector.add({
            citations: [citation],
            coverageAndLimitations: limitations,
            hasInsufficientEvidence:
              metadata.coverageStatus !== 'full' ||
              metadata.sourceStatus !== 'available' ||
              metadata.truncated ||
              metadata.invalidGeometriesSkipped > 0,
          });
          return {
            metadata,
            bbox: bounds,
            citation,
            coverageAndLimitations: limitations,
            items: result.features.map(({ id, properties }) => ({
              id,
              ...properties,
            })),
          };
        },
      ),
      define(
        'get_risk_methodology',
        'Consulta metodologia e faixas de pontuação de risco.',
        empty,
        () => this.risk.getMethodology(),
      ),
      define(
        'run_risk_analysis',
        'Analisa o risco de uma área. Persistir no histórico exige autorização explícita do usuário.',
        z.strictObject({
          areaId: uuid,
          layerIds: z.array(layerId).min(1).max(layerCatalog.length).optional(),
          limitPerLayer: z.number().int().min(1).optional(),
          persistSnapshot: z.boolean().optional(),
          userConfirmedPersistence: z.boolean().optional(),
        }),
        async (
          { persistSnapshot, userConfirmedPersistence, ...input },
          context,
        ) => {
          if (
            persistSnapshot &&
            !(userConfirmedPersistence && context.allowPersistSnapshot)
          ) {
            context.requiresPersistenceConfirmation = true;
            return {
              status: 'confirmation_required',
              requiresPersistenceConfirmation: true,
              message:
                'Persistir esta análise no histórico exige confirmação explícita do usuário. Execute sem persistSnapshot para consulta imediata ou solicite autorização.',
            };
          }
          const request = parseRiskAnalyzeBody(input);
          if (persistSnapshot) {
            const analysis = await this.reports.create(request);
            context.persistedAnalysisId = analysis.id;
            context.activeAnalysisId = analysis.id;
            const packet = evidenceSummary(buildEvidencePacket(analysis));
            context.evidenceCollector.add(packet);
            return {
              ...riskSummary(analysis, packet),
              persistedAnalysisId: analysis.id,
            };
          }
          const analysis = await this.risk.analyze(request);
          const packet = buildRiskEvidenceFromAnalysis(analysis);
          context.evidenceCollector.add(packet);
          return riskSummary(analysis, packet);
        },
      ),
      define(
        'list_risk_analyses',
        'Lista resumos de análises já registradas.',
        z.strictObject({
          areaId: uuid.optional(),
          severity: z
            .enum(riskMethodology.severityBands.map(({ severity }) => severity))
            .optional(),
          completeness: z
            .enum(['complete', 'partial', 'insufficient'])
            .optional(),
          limit: listLimit,
        }),
        ({ limit, ...input }) =>
          this.reports.list(
            parseReportsListQuery({
              ...Object.fromEntries(
                Object.entries(input).filter(
                  ([, value]) => value !== undefined,
                ),
              ),
              ...(limit === undefined ? {} : { limit: limit.toString() }),
            }),
          ),
      ),
      define(
        'get_risk_analysis',
        'Consulta análise registrada e suas evidências.',
        z.strictObject({ analysisId: uuid }),
        async ({ analysisId }, context) => {
          const analysis = await this.reports.findOne(analysisId);
          const packet = evidenceSummary(buildEvidencePacket(analysis));
          context.activeAnalysisId = analysis.id;
          context.evidenceCollector.add(packet);
          return { id: analysis.id, ...riskSummary(analysis, packet) };
        },
      ),
      define(
        'compare_risk_analyses',
        'Compara dois registros e identifica mudanças e limites de comparação.',
        z.strictObject({
          baseAnalysisId: uuid,
          targetAnalysisId: uuid,
        }),
        async ({ baseAnalysisId, targetAnalysisId }, context) => {
          const { comparison, targetSnapshot } = await this.reports.compare(
            baseAnalysisId,
            targetAnalysisId,
            true,
          );
          const packet = evidenceSummary(
            buildEvidencePacket(targetSnapshot, comparison),
          );
          context.evidenceCollector.add(packet);
          const { warnings, datasetEditionChanges, summaryDelta, layerDeltas } =
            comparison;
          return {
            baseAnalysisId,
            targetAnalysisId,
            warnings,
            datasetEditionChanges,
            summaryDelta,
            layerDeltas,
            ...packet,
          };
        },
      ),
      define(
        'get_dataset_lineage_and_quality',
        'Consulta edições, qualidade e execuções recentes das fontes.',
        z.strictObject({
          includeRuns: z.boolean().optional(),
        }),
        async ({ includeRuns }) => {
          const [editions, quality, runs] = await Promise.all([
            this.datasets.findEditions(parseDatasetsQuery({})),
            this.datasets.checkQuality(),
            includeRuns
              ? this.datasets.findRuns(parseDatasetRunsQuery({ limit: '10' }))
              : undefined,
          ]);
          return { editions, quality, ...(runs ? { runs } : {}) };
        },
      ),
    ];
  }

  toAiSdkTools(
    context: AiToolTurnContext,
    sanitize = (text: string) => text,
  ): ToolSet {
    return Object.fromEntries(
      this.getToolDefinitions().map((definition) => [
        definition.name,
        tool({
          description: definition.description,
          inputSchema: definition.inputSchema,
          execute: async (input: unknown, { abortSignal }) => {
            abortSignal?.throwIfAborted();
            if (context.toolCallCount >= context.maxToolCalls) {
              return {
                status: 'blocked',
                message:
                  'Limite de chamadas de ferramentas por turno atingido.',
              };
            }
            context.toolCallCount++;
            const result = await definition.execute(input, context);
            const json = JSON.stringify(result, (_key, value: unknown) =>
              typeof value === 'string' ? sanitize(value) : value,
            );
            return z.json().parse(JSON.parse(json));
          },
        }),
      ]),
    );
  }
}

export function buildRiskEvidenceFromAnalysis(analysis: RiskAnalysisResponse) {
  const key = `${analysis.target.areaId ?? 'geometry'}:${analysis.analyzedAt}`;
  const packet = evidenceSummary(buildRiskEvidence(analysis, key));
  return {
    ...packet,
    citations: packet.citations.map((citation) => ({
      ...citation,
      bbox:
        citation.bbox ??
        (['analysis', 'layer'].includes(citation.kind)
          ? analysis.target.bbox
          : null),
    })),
  };
}
