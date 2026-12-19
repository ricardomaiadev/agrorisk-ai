import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { databaseEnvFilePath } from './database.config.js';
import { DatabaseService } from './database.service.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      envFilePath: databaseEnvFilePath,
    }),
  ],
  providers: [DatabaseService],
  exports: [DatabaseService],
})
export class DatabaseModule {}
