import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import {
  parseEditionQuery,
  parseIbgeCode,
  parseMunicipalitiesQuery,
} from './municipalities.query.js';
import { MunicipalitiesService } from './municipalities.service.js';

const GEOJSON_CONTENT_TYPE = 'application/geo+json; charset=utf-8';

@Controller('municipalities')
export class MunicipalitiesController {
  constructor(private readonly municipalities: MunicipalitiesService) {}

  @Get()
  @Header('Content-Type', GEOJSON_CONTENT_TYPE)
  findAll(@Query() query: Record<string, unknown>) {
    return this.municipalities.findAll(parseMunicipalitiesQuery(query));
  }

  @Get(':ibgeCode')
  @Header('Content-Type', GEOJSON_CONTENT_TYPE)
  findByIbgeCode(
    @Param('ibgeCode') ibgeCode: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.municipalities.findByIbgeCode(
      parseIbgeCode(ibgeCode),
      parseEditionQuery(query),
    );
  }
}
