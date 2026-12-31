import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { MunicipalitiesController } from './municipalities.controller.js';
import { MunicipalitiesService } from './municipalities.service.js';

@Module({
  imports: [DatabaseModule],
  controllers: [MunicipalitiesController],
  exports: [MunicipalitiesService],
  providers: [MunicipalitiesService],
})
export class MunicipalitiesModule {}
