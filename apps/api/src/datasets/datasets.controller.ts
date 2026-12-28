import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { DatasetsService } from './datasets.service.js';
import {
  parseDatasetRunsQuery,
  parseDatasetsQuery,
} from './datasets.validation.js';

@Controller('datasets')
export class DatasetsController {
  constructor(private readonly datasets: DatasetsService) {}

  @Get()
  findEditions(@Query() query: Record<string, unknown>) {
    return this.datasets.findEditions(parseDatasetsQuery(query));
  }

  @Get('runs')
  findRuns(@Query() query: Record<string, unknown>) {
    return this.datasets.findRuns(parseDatasetRunsQuery(query));
  }

  @Get('quality')
  checkQuality(@Query() query: Record<string, unknown>) {
    if (Object.keys(query).length > 0) {
      throw new BadRequestException('Unknown query parameter');
    }
    return this.datasets.checkQuality();
  }
}
