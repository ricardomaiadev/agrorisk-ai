import { BadRequestException, NotFoundException } from '@nestjs/common';
import { parseAreaId } from '../areas/areas.validation.js';
import {
  layerCatalog,
  type BBox,
  type LayerCatalogDefinition,
} from './layers.catalog.js';

export interface LayerFeaturesQuery {
  bbox: BBox | null;
  areaId: string | null;
  limit: number;
}

export function parseLayerId(raw: string): LayerCatalogDefinition {
  if (!raw || raw.includes('\0'))
    throw new BadRequestException('Invalid layer ID');
  const layer = layerCatalog.find(({ id }) => id === raw);
  if (!layer) throw new NotFoundException('Layer not found');
  return layer;
}

function parseBbox(value: string): BBox {
  const parts = value.split(',');
  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu;
  if (parts.length !== 4 || parts.some((part) => !decimal.test(part.trim()))) {
    throw new BadRequestException(
      'bbox must contain minLng,minLat,maxLng,maxLat',
    );
  }
  const numbers = parts.map(Number);
  const [minLng, minLat, maxLng, maxLat] = numbers;
  if (
    !numbers.every(Number.isFinite) ||
    minLng < -180 ||
    maxLng > 180 ||
    minLng >= maxLng ||
    minLat < -90 ||
    maxLat > 90 ||
    minLat >= maxLat
  ) {
    throw new BadRequestException(
      'bbox must be ordered and within longitude and latitude limits',
    );
  }
  return [minLng, minLat, maxLng, maxLat];
}

export function parseLayerFeaturesQuery(
  rawQuery: Record<string, unknown>,
  layer: LayerCatalogDefinition,
): LayerFeaturesQuery {
  const query: LayerFeaturesQuery = {
    bbox: null,
    areaId: null,
    limit: layer.defaultLimit,
  };
  for (const [key, value] of Object.entries(rawQuery)) {
    if (key !== 'bbox' && key !== 'areaId' && key !== 'limit') {
      throw new BadRequestException('Unknown query parameter');
    }
    if (typeof value !== 'string' || value.includes('\0')) {
      throw new BadRequestException(
        `${key} must be a single string without NUL characters`,
      );
    }
    if (key === 'bbox') query.bbox = parseBbox(value);
    if (key === 'areaId') query.areaId = parseAreaId(value);
    if (key === 'limit') {
      const limit = Number(value);
      if (!/^\d+$/u.test(value) || limit < 1 || limit > layer.maxLimit) {
        throw new BadRequestException(
          `limit must be an integer between 1 and ${layer.maxLimit}`,
        );
      }
      query.limit = limit;
    }
  }
  if (!query.bbox && !query.areaId)
    throw new BadRequestException('bbox or areaId is required');
  return query;
}
