import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { parseAreaId } from '../areas/areas.validation.js';
import { parseRiskAnalyzeBody } from '../risk/risk.validation.js';
import { formatRiskReport } from './reports.formatters.js';
import { ReportsService } from './reports.service.js';
import {
  assertEmptyQuery,
  parseAnalysisId,
  parseCompareQuery,
  parseReportQuery,
  parseReportsListQuery,
} from './reports.validation.js';

const jsonContentType = 'application/json; charset=utf-8';

@Controller('risk/analyses')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Post()
  @Header('Content-Type', jsonContentType)
  create(@Body() body: unknown, @Query() query: Record<string, unknown>) {
    assertEmptyQuery(query);
    return this.reports.create(parseRiskAnalyzeBody(body));
  }

  @Get()
  @Header('Content-Type', jsonContentType)
  list(@Query() query: Record<string, unknown>) {
    return this.reports.list(parseReportsListQuery(query));
  }

  @Get('compare')
  @Header('Content-Type', jsonContentType)
  compare(@Query() query: Record<string, unknown>) {
    const { baseId, targetId } = parseCompareQuery(query);
    return this.reports.compare(baseId, targetId);
  }

  @Get(':id')
  @Header('Content-Type', jsonContentType)
  detail(@Param('id') id: string, @Query() query: Record<string, unknown>) {
    return this.reports.findOne(parseAnalysisId(id, query));
  }

  @Get(':id/report')
  async report(
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
  ) {
    const format = parseReportQuery(query);
    const analysis = await this.reports.findOne(parseAreaId(id));
    const { content, contentType } = formatRiskReport(analysis, format);
    return new StreamableFile(Buffer.from(content, 'utf8'), {
      type: contentType,
      disposition: `attachment; filename="agrorisk-relatorio-${id.slice(0, 8)}.${format}"`,
    });
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string, @Query() query: Record<string, unknown>) {
    return this.reports.remove(parseAnalysisId(id, query));
  }
}
