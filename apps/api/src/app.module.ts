import { Module } from '@nestjs/common';
import { AiModule } from './ai/ai.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AreasModule } from './areas/areas.module.js';
import { DatasetsModule } from './datasets/datasets.module.js';
import { HealthModule } from './health/health.module.js';
import { LayersModule } from './layers/layers.module.js';
import { MunicipalitiesModule } from './municipalities/municipalities.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { RiskModule } from './risk/risk.module.js';

@Module({
  imports: [
    HealthModule,
    MunicipalitiesModule,
    AreasModule,
    LayersModule,
    RiskModule,
    ReportsModule,
    DatasetsModule,
    AiModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
