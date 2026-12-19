import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';
import {
  DATABASE_TIMEOUT_MS,
  getDatabaseConnectionConfig,
} from './database.config.js';

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool: Pool;

  constructor(config: ConfigService) {
    this.pool = new Pool({
      ...getDatabaseConnectionConfig(config),
      statement_timeout: DATABASE_TIMEOUT_MS,
      query_timeout: DATABASE_TIMEOUT_MS,
    });
    this.pool.on('error', () => {
      this.logger.warn('An idle PostgreSQL connection failed');
    });
  }

  async checkPostgis(): Promise<void> {
    await this.pool.query('SELECT PostGIS_Version()');
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
