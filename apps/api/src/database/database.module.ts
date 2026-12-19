import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseService } from './database.service.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      envFilePath: resolve(import.meta.dirname, '../../../../.env'),
    }),
  ],
  providers: [DatabaseService],
  exports: [DatabaseService],
})
export class DatabaseModule {}
