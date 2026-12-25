import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AreasModule } from './areas/areas.module.js';
import { HealthModule } from './health/health.module.js';
import { LayersModule } from './layers/layers.module.js';
import { MunicipalitiesModule } from './municipalities/municipalities.module.js';

@Module({
  imports: [HealthModule, MunicipalitiesModule, AreasModule, LayersModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
