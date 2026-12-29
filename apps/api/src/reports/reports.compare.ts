import type {
  RiskEvidenceProperties,
  RiskLayerResult,
} from '../risk/risk.service.js';
import type {
  DatasetEditionSnapshot,
  RiskAnalysisRecord,
  RiskAnalysisSummaryItem,
} from './reports.service.js';

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortedKeys<T>(base: Map<string, T>, target: Map<string, T>): string[] {
  return [...new Set([...base.keys(), ...target.keys()])].sort(compareText);
}

function summarize(record: RiskAnalysisRecord): RiskAnalysisSummaryItem {
  return {
    id: record.id,
    createdAt: record.createdAt,
    analyzedAt: record.analyzedAt,
    methodologyVersion: record.methodologyVersion,
    geometryHash: record.geometryHash,
    requestedLayerIds: record.requestedLayerIds,
    target: record.target,
    summary: record.summary,
    datasetEditionCount: record.datasetEditions.length,
  };
}

export interface RiskLayerComparisonDelta {
  layerId: RiskLayerResult['layerId'];
  layerName: string;
  shortName: string;
  inBase: boolean;
  inTarget: boolean;
  baseStatus: RiskLayerResult['status'] | null;
  targetStatus: RiskLayerResult['status'] | null;
  baseCoverageStatus: RiskLayerResult['coverageStatus'] | null;
  targetCoverageStatus: RiskLayerResult['coverageStatus'] | null;
  basePoints: number | null;
  targetPoints: number | null;
  pointsDelta: number | null;
  baseOverlapAreaHa: number | null;
  targetOverlapAreaHa: number | null;
  overlapAreaHaDelta: number | null;
  baseOverlapPct: number | null;
  targetOverlapPct: number | null;
  overlapPctDelta: number | null;
  baseEvidenceCount: number | null;
  targetEvidenceCount: number | null;
  evidenceCountDelta: number | null;
}

function compareLayers(
  base: RiskAnalysisRecord,
  target: RiskAnalysisRecord,
): RiskLayerComparisonDelta[] {
  const before = new Map<string, RiskLayerResult>(
    base.layers.map((layer) => [layer.layerId, layer]),
  );
  const after = new Map<string, RiskLayerResult>(
    target.layers.map((layer) => [layer.layerId, layer]),
  );
  return sortedKeys(before, after).map((layerId) => {
    const baseLayer = before.get(layerId) ?? null;
    const targetLayer = after.get(layerId) ?? null;
    const ref = (targetLayer ?? baseLayer)!;
    const comparable =
      baseLayer !== null &&
      targetLayer !== null &&
      baseLayer.status === 'evaluated' &&
      targetLayer.status === 'evaluated';
    return {
      layerId: ref.layerId,
      layerName: ref.layerName,
      shortName: ref.shortName,
      inBase: baseLayer !== null,
      inTarget: targetLayer !== null,
      baseStatus: baseLayer?.status ?? null,
      targetStatus: targetLayer?.status ?? null,
      baseCoverageStatus: baseLayer?.coverageStatus ?? null,
      targetCoverageStatus: targetLayer?.coverageStatus ?? null,
      basePoints: baseLayer?.points ?? null,
      targetPoints: targetLayer?.points ?? null,
      pointsDelta: comparable ? targetLayer.points - baseLayer.points : null,
      baseOverlapAreaHa: baseLayer?.overlapAreaHa ?? null,
      targetOverlapAreaHa: targetLayer?.overlapAreaHa ?? null,
      overlapAreaHaDelta: comparable
        ? targetLayer.overlapAreaHa - baseLayer.overlapAreaHa
        : null,
      baseOverlapPct: baseLayer?.overlapPct ?? null,
      targetOverlapPct: targetLayer?.overlapPct ?? null,
      overlapPctDelta: comparable
        ? targetLayer.overlapPct - baseLayer.overlapPct
        : null,
      baseEvidenceCount: baseLayer?.intersectedFeatureCount ?? null,
      targetEvidenceCount: targetLayer?.intersectedFeatureCount ?? null,
      evidenceCountDelta: comparable
        ? targetLayer.intersectedFeatureCount -
          baseLayer.intersectedFeatureCount
        : null,
    };
  });
}

export interface RiskEvidenceDiffItem {
  evidenceId: string;
  layerId: RiskEvidenceProperties['layerId'];
  layerShortName: string;
  featureKey: string;
  title: string;
  changeType: 'added' | 'removed' | 'changed';
  baseStatus: string | null;
  targetStatus: string | null;
  baseOverlapAreaHa: number | null;
  targetOverlapAreaHa: number | null;
  overlapAreaHaDelta: number;
  baseOverlapPct: number | null;
  targetOverlapPct: number | null;
  changedFields: ('title' | 'status' | 'overlapAreaHa')[];
}

function compareEvidences(
  base: RiskAnalysisRecord,
  target: RiskAnalysisRecord,
  comparableLayerIds: Set<string>,
) {
  const before = new Map<string, RiskEvidenceProperties>(
    base.evidences.features
      .filter(({ properties }) => comparableLayerIds.has(properties.layerId))
      .map(({ properties }) => [properties.evidenceId, properties]),
  );
  const after = new Map<string, RiskEvidenceProperties>(
    target.evidences.features
      .filter(({ properties }) => comparableLayerIds.has(properties.layerId))
      .map(({ properties }) => [properties.evidenceId, properties]),
  );
  const added: RiskEvidenceDiffItem[] = [];
  const removed: RiskEvidenceDiffItem[] = [];
  const changed: RiskEvidenceDiffItem[] = [];
  let unchangedCount = 0;

  for (const evidenceId of new Set([...before.keys(), ...after.keys()])) {
    const baseEvidence = before.get(evidenceId) ?? null;
    const targetEvidence = after.get(evidenceId) ?? null;
    const evidence = (targetEvidence ?? baseEvidence)!;
    const baseArea = baseEvidence?.overlapAreaHa ?? 0;
    const targetArea = targetEvidence?.overlapAreaHa ?? 0;
    const overlapAreaHaDelta = targetArea - baseArea;

    if (!baseEvidence) {
      added.push({
        evidenceId,
        layerId: evidence.layerId,
        layerShortName: evidence.layerShortName,
        featureKey: evidence.featureKey,
        title: evidence.title,
        changeType: 'added',
        baseStatus: null,
        targetStatus: targetEvidence!.status,
        baseOverlapAreaHa: null,
        targetOverlapAreaHa: targetEvidence!.overlapAreaHa,
        overlapAreaHaDelta,
        baseOverlapPct: null,
        targetOverlapPct: targetEvidence!.overlapPct,
        changedFields: [],
      });
    } else if (!targetEvidence) {
      removed.push({
        evidenceId,
        layerId: evidence.layerId,
        layerShortName: evidence.layerShortName,
        featureKey: evidence.featureKey,
        title: evidence.title,
        changeType: 'removed',
        baseStatus: baseEvidence.status,
        targetStatus: null,
        baseOverlapAreaHa: baseEvidence.overlapAreaHa,
        targetOverlapAreaHa: null,
        overlapAreaHaDelta,
        baseOverlapPct: baseEvidence.overlapPct,
        targetOverlapPct: null,
        changedFields: [],
      });
    } else {
      const changedFields: ('title' | 'status' | 'overlapAreaHa')[] = [];
      if (baseEvidence.title !== targetEvidence.title) {
        changedFields.push('title');
      }
      if (baseEvidence.status !== targetEvidence.status) {
        changedFields.push('status');
      }
      if (
        Math.abs(overlapAreaHaDelta) >= 0.01 ||
        // Adding the threshold avoids cancellation on decimal values at the boundary.
        Math.max(baseArea, targetArea) >= Math.min(baseArea, targetArea) + 0.01
      ) {
        changedFields.push('overlapAreaHa');
      }
      if (changedFields.length > 0) {
        changed.push({
          evidenceId,
          layerId: evidence.layerId,
          layerShortName: evidence.layerShortName,
          featureKey: evidence.featureKey,
          title: evidence.title,
          changeType: 'changed',
          baseStatus: baseEvidence.status,
          targetStatus: targetEvidence.status,
          baseOverlapAreaHa: baseEvidence.overlapAreaHa,
          targetOverlapAreaHa: targetEvidence.overlapAreaHa,
          overlapAreaHaDelta,
          baseOverlapPct: baseEvidence.overlapPct,
          targetOverlapPct: targetEvidence.overlapPct,
          changedFields,
        });
      } else {
        unchangedCount++;
      }
    }
  }

  const order = (a: RiskEvidenceDiffItem, b: RiskEvidenceDiffItem) =>
    Math.abs(b.overlapAreaHaDelta) - Math.abs(a.overlapAreaHaDelta) ||
    compareText(a.evidenceId, b.evidenceId);
  return {
    added: added.sort(order),
    removed: removed.sort(order),
    changed: changed.sort(order),
    unchangedCount,
  };
}

function indexEditions(editions: DatasetEditionSnapshot[]) {
  const indexed = new Map<string, DatasetEditionSnapshot>();
  // Compare the latest edition when a territorial scope has multiple published editions.
  const ordered = [...editions].sort(
    (a, b) =>
      compareText(b.updatedAt, a.updatedAt) ||
      compareText(b.collectedAt, a.collectedAt) ||
      compareText(b.id, a.id),
  );
  for (const edition of ordered) {
    const key = `${edition.datasetKey}:${edition.scopeKey}`;
    if (!indexed.has(key)) indexed.set(key, edition);
  }
  return indexed;
}

export interface DatasetEditionChange {
  datasetKey: string;
  scopeKey: string;
  changeType: 'added' | 'removed' | 'updated';
  baseEdition: string | null;
  targetEdition: string | null;
  baseChecksum: string | null;
  targetChecksum: string | null;
  baseUpdatedAt: string | null;
  targetUpdatedAt: string | null;
}

function compareEditions(
  base: RiskAnalysisRecord,
  target: RiskAnalysisRecord,
): DatasetEditionChange[] {
  const before = indexEditions(base.datasetEditions);
  const after = indexEditions(target.datasetEditions);
  const changes: DatasetEditionChange[] = [];
  for (const key of sortedKeys(before, after)) {
    const a = before.get(key) ?? null;
    const b = after.get(key) ?? null;
    if (
      a &&
      b &&
      a.edition === b.edition &&
      a.sourceChecksum === b.sourceChecksum &&
      a.updatedAt === b.updatedAt
    ) {
      continue;
    }
    const { datasetKey, scopeKey } = (b ?? a)!;
    changes.push({
      datasetKey,
      scopeKey,
      changeType: !a ? 'added' : !b ? 'removed' : 'updated',
      baseEdition: a?.edition ?? null,
      targetEdition: b?.edition ?? null,
      baseChecksum: a?.sourceChecksum ?? null,
      targetChecksum: b?.sourceChecksum ?? null,
      baseUpdatedAt: a?.updatedAt ?? null,
      targetUpdatedAt: b?.updatedAt ?? null,
    });
  }
  return changes;
}

export interface RiskComparisonResponse {
  comparedAt: string;
  base: RiskAnalysisSummaryItem;
  target: RiskAnalysisSummaryItem;
  sameArea: boolean;
  geometryChanged: boolean;
  areaDeltaHa: number;
  methodologyChanged: boolean;
  layersChanged: boolean;
  summaryDelta: {
    scoreDelta: number | null;
    severityChanged: boolean;
    completenessChanged: boolean;
    totalAffectedAreaHaDelta: number;
    totalAffectedPctDelta: number;
    totalEvidenceCountDelta: number;
    layersWithOverlapsDelta: number;
  };
  layerDeltas: RiskLayerComparisonDelta[];
  evidenceDiff: ReturnType<typeof compareEvidences>;
  datasetEditionChanges: DatasetEditionChange[];
  warnings: string[];
}

export function compareRiskAnalyses(
  base: RiskAnalysisRecord,
  target: RiskAnalysisRecord,
): RiskComparisonResponse {
  const geometryChanged = base.geometryHash !== target.geometryHash;
  const sameArea =
    base.target.areaId !== null
      ? base.target.areaId === target.target.areaId
      : base.target.mode === 'geometry' &&
        target.target.mode === 'geometry' &&
        !geometryChanged;
  const methodologyChanged =
    base.methodologyVersion !== target.methodologyVersion;
  const baseLayers = new Set(base.requestedLayerIds);
  const layersChanged =
    baseLayers.size !== target.requestedLayerIds.length ||
    target.requestedLayerIds.some((id) => !baseLayers.has(id));
  const layerDeltas = compareLayers(base, target);
  const comparableLayerIds = new Set(
    layerDeltas
      .filter(
        (delta) =>
          delta.baseStatus === 'evaluated' &&
          delta.targetStatus === 'evaluated',
      )
      .map((delta) => delta.layerId),
  );
  const nonComparableLayerIds = layerDeltas
    .filter((delta) => !comparableLayerIds.has(delta.layerId))
    .map((delta) => delta.shortName);
  const datasetEditionChanges = compareEditions(base, target);
  const warnings: string[] = [];
  if (target.analyzedAt < base.analyzedAt)
    warnings.push('A análise de destino é anterior à análise base.');
  if (!sameArea)
    warnings.push('As análises não puderam ser vinculadas à mesma área.');
  if (geometryChanged)
    warnings.push('A geometria do alvo mudou entre as análises.');
  if (methodologyChanged)
    warnings.push('A versão da metodologia mudou entre as análises.');
  if (layersChanged)
    warnings.push('O conjunto de camadas solicitadas mudou entre as análises.');
  if (nonComparableLayerIds.length > 0)
    warnings.push(
      `Sem comparação de deltas e evidências para camadas não avaliadas em ambas as análises: ${nonComparableLayerIds.join(', ')}.`,
    );
  if (base.summary.completeness !== 'complete')
    warnings.push(
      `A análise base tem cobertura ${base.summary.completeness === 'partial' ? 'parcial' : 'insuficiente'}.`,
    );
  if (target.summary.completeness !== 'complete')
    warnings.push(
      `A análise de destino tem cobertura ${target.summary.completeness === 'partial' ? 'parcial' : 'insuficiente'}.`,
    );
  if (datasetEditionChanges.length > 0)
    warnings.push(
      'As edições dos dados de referência ou das fontes sob demanda mudaram.',
    );

  const a = base.summary;
  const b = target.summary;
  return {
    comparedAt: new Date().toISOString(),
    base: summarize(base),
    target: summarize(target),
    sameArea,
    geometryChanged,
    areaDeltaHa:
      Number((target.target.areaHa - base.target.areaHa).toFixed(4)) || 0,
    methodologyChanged,
    layersChanged,
    summaryDelta: {
      scoreDelta:
        a.score === null || b.score === null ? null : b.score - a.score,
      severityChanged: a.severity !== b.severity,
      completenessChanged: a.completeness !== b.completeness,
      totalAffectedAreaHaDelta: b.totalAffectedAreaHa - a.totalAffectedAreaHa,
      totalAffectedPctDelta: b.totalAffectedPct - a.totalAffectedPct,
      totalEvidenceCountDelta: b.totalEvidenceCount - a.totalEvidenceCount,
      layersWithOverlapsDelta: b.layersWithOverlaps - a.layersWithOverlaps,
    },
    layerDeltas,
    evidenceDiff: compareEvidences(base, target, comparableLayerIds),
    datasetEditionChanges,
    warnings,
  };
}
