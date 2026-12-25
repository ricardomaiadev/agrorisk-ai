import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { AreasController } from './areas.controller.js';
import { AreasService } from './areas.service.js';

@Module({
  imports: [DatabaseModule],
  controllers: [AreasController],
  providers: [AreasService],
})
export class AreasModule {}
