import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { HealthModule } from './health/health.module.js';
import { MunicipalitiesModule } from './municipalities/municipalities.module.js';

@Module({
  imports: [HealthModule, MunicipalitiesModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
