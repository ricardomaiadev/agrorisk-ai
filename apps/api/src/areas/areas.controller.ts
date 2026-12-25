import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { AreasService } from './areas.service.js';
import {
  parseAreaId,
  parseAreasQuery,
  parseCreateAreaBody,
  parsePreviewAreaBody,
  parseUpdateAreaBody,
} from './areas.validation.js';

const GEOJSON_CONTENT_TYPE = 'application/geo+json; charset=utf-8';

@Controller('areas')
export class AreasController {
  constructor(private readonly areas: AreasService) {}

  @Get()
  @Header('Content-Type', GEOJSON_CONTENT_TYPE)
  findAll(@Query() query: Record<string, unknown>) {
    return this.areas.findAll(parseAreasQuery(query));
  }

  @Post('preview')
  @HttpCode(200)
  @Header('Content-Type', GEOJSON_CONTENT_TYPE)
  preview(@Body() body: unknown) {
    return this.areas.preview(parsePreviewAreaBody(body).geometry);
  }

  @Post()
  @HttpCode(201)
  @Header('Content-Type', GEOJSON_CONTENT_TYPE)
  create(@Body() body: unknown) {
    return this.areas.create(parseCreateAreaBody(body));
  }

  @Get(':id')
  @Header('Content-Type', GEOJSON_CONTENT_TYPE)
  findById(@Param('id') id: string) {
    return this.areas.findById(parseAreaId(id));
  }

  @Patch(':id')
  @Header('Content-Type', GEOJSON_CONTENT_TYPE)
  update(@Param('id') id: string, @Body() body: unknown) {
    return this.areas.update(parseAreaId(id), parseUpdateAreaBody(body));
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string): Promise<void> {
    await this.areas.remove(parseAreaId(id));
  }
}
