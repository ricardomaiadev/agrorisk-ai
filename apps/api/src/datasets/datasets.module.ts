import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { DatasetsController } from './datasets.controller.js';
import { DatasetsService } from './datasets.service.js';

@Module({
  imports: [DatabaseModule],
  controllers: [DatasetsController],
  exports: [DatasetsService],
  providers: [DatasetsService],
})
export class DatasetsModule {}
