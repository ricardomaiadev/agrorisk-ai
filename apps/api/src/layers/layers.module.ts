import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { LayersController } from './layers.controller.js';
import { LayersService } from './layers.service.js';
import { LayersWfsClient } from './layers.wfs.js';

@Module({
  imports: [DatabaseModule],
  controllers: [LayersController],
  providers: [LayersService, LayersWfsClient],
  exports: [LayersWfsClient, LayersService],
})
export class LayersModule {}
