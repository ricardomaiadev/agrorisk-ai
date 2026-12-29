import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { LayersModule } from '../layers/layers.module.js';
import { RiskController } from './risk.controller.js';
import { RiskService } from './risk.service.js';

@Module({
  imports: [DatabaseModule, LayersModule],
  controllers: [RiskController],
  providers: [RiskService],
  exports: [RiskService],
})
export class RiskModule {}
