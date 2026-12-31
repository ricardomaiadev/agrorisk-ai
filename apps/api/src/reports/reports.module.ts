import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { RiskModule } from '../risk/risk.module.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({
  imports: [DatabaseModule, RiskModule],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
