import { BadRequestException } from '@nestjs/common';
import {
  parseAreaGeometry,
  parseAreaId,
  type AreaGeometry,
} from '../areas/areas.validation.js';
import { layerCatalog, type LayerId } from '../layers/layers.catalog.js';

export type RiskAnalyzeRequest = {
  layerIds: LayerId[];
  limitPerLayer: number | null;
} & (
  | { areaId: string; geometry?: never }
  | { areaId?: never; geometry: AreaGeometry }
);

const allowedKeys = new Set([
  'areaId',
  'geometry',
  'layerIds',
  'limitPerLayer',
]);
const layersById = new Map(layerCatalog.map((layer) => [layer.id, layer]));

function rejectNul(body: unknown): void {
  const pending = [body];
  const visited = new Set<object>();
  while (pending.length > 0) {
    const value = pending.pop();
    if (typeof value === 'string' && value.includes('\0')) {
      throw new BadRequestException('Body must not contain NUL characters');
    }
    if (typeof value === 'object' && value !== null && !visited.has(value)) {
      visited.add(value);
      for (const [key, field] of Object.entries(value)) {
        if (key.includes('\0')) {
          throw new BadRequestException('Body must not contain NUL characters');
        }
        pending.push(field);
      }
    }
  }
}

function parseLayerIds(value: unknown): LayerId[] {
  if (value === undefined) return layerCatalog.map((layer) => layer.id);
  if (!Array.isArray(value) || value.length === 0) {
    throw new BadRequestException('layerIds must be a non-empty array');
  }
  const ids = new Set<LayerId>();
  for (const id of value as unknown[]) {
    if (typeof id !== 'string' || !layersById.has(id as LayerId)) {
      throw new BadRequestException('layerIds must contain valid layer IDs');
    }
    if (ids.has(id as LayerId)) {
      throw new BadRequestException('layerIds must not contain duplicates');
    }
    ids.add(id as LayerId);
  }
  return [...ids];
}

export function parseRiskAnalyzeBody(rawBody: unknown): RiskAnalyzeRequest {
  if (
    typeof rawBody !== 'object' ||
    rawBody === null ||
    Array.isArray(rawBody)
  ) {
    throw new BadRequestException('Body must be an object');
  }
  if (Object.keys(rawBody).some((key) => !allowedKeys.has(key))) {
    throw new BadRequestException('Body contains unknown fields');
  }
  rejectNul(rawBody);
  const { areaId, geometry, layerIds, limitPerLayer } = rawBody as Record<
    string,
    unknown
  >;

  if ((areaId === undefined) === (geometry === undefined)) {
    throw new BadRequestException('Provide exactly one of areaId or geometry');
  }
  const selectedIds = parseLayerIds(layerIds);
  const maxLimit = Math.min(
    ...layerCatalog
      .filter((layer) => selectedIds.includes(layer.id))
      .map((layer) => layer.maxLimit),
  );
  if (
    limitPerLayer !== undefined &&
    (typeof limitPerLayer !== 'number' ||
      !Number.isInteger(limitPerLayer) ||
      limitPerLayer < 1 ||
      limitPerLayer > maxLimit)
  ) {
    throw new BadRequestException(
      `limitPerLayer must be an integer between 1 and ${maxLimit}`,
    );
  }
  if (geometry !== undefined) {
    if (
      typeof geometry !== 'object' ||
      geometry === null ||
      Array.isArray(geometry)
    ) {
      throw new BadRequestException('geometry must be an object');
    }
    if (
      Object.keys(geometry).some(
        (key) => key !== 'type' && key !== 'coordinates',
      )
    ) {
      throw new BadRequestException('geometry contains unknown fields');
    }
  }
  const options = {
    layerIds: selectedIds,
    limitPerLayer: limitPerLayer ?? null,
  };
  if (areaId === undefined) {
    return { ...options, geometry: parseAreaGeometry(geometry) };
  }
  if (typeof areaId !== 'string') {
    throw new BadRequestException('areaId must be a UUID');
  }
  return { ...options, areaId: parseAreaId(areaId) };
}
