import { Body, Controller, Get, Header, HttpCode, Post } from '@nestjs/common';
import { RiskService } from './risk.service.js';
import { parseRiskAnalyzeBody } from './risk.validation.js';

@Controller('risk')
export class RiskController {
  constructor(private readonly risk: RiskService) {}

  @Get('methodology')
  @Header('Content-Type', 'application/json; charset=utf-8')
  getMethodology() {
    return this.risk.getMethodology();
  }

  @Post('analyze')
  @HttpCode(200)
  @Header('Content-Type', 'application/json; charset=utf-8')
  analyze(@Body() body: unknown) {
    return this.risk.analyze(parseRiskAnalyzeBody(body));
  }
}
