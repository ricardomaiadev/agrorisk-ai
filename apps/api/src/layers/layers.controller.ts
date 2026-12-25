import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { LayersService } from './layers.service.js';
import { parseLayerFeaturesQuery, parseLayerId } from './layers.validation.js';

@Controller('layers')
export class LayersController {
  constructor(private readonly layers: LayersService) {}

  @Get()
  @Header('Content-Type', 'application/json; charset=utf-8')
  getCatalog() {
    return { layers: this.layers.getCatalog() };
  }

  @Get(':layerId/features')
  @Header('Content-Type', 'application/geo+json; charset=utf-8')
  getFeatures(
    @Param('layerId') layerId: string,
    @Query() rawQuery: Record<string, unknown>,
  ) {
    const layer = parseLayerId(layerId);
    return this.layers.getFeatures(
      layer,
      parseLayerFeaturesQuery(rawQuery, layer),
    );
  }
}
