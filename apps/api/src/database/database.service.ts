import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';

const DATABASE_TIMEOUT_MS = 2_000;

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool: Pool;

  constructor(config: ConfigService) {
    const database = config.get<string>('POSTGRES_DB');
    const user = config.get<string>('POSTGRES_USER');
    const password = config.get<string>('POSTGRES_PASSWORD');
    const host = config.get<string>('POSTGRES_HOST', '127.0.0.1');
    const portValue = config.get<string>('POSTGRES_PORT', '5432');
    const port = Number(portValue);

    if (!database?.trim()) {
      throw new Error('POSTGRES_DB must be set');
    }
    if (!user?.trim()) {
      throw new Error('POSTGRES_USER must be set');
    }
    if (!password) {
      throw new Error('POSTGRES_PASSWORD must be set');
    }
    if (!host || /[\s/]/u.test(host)) {
      throw new Error('POSTGRES_HOST must be a hostname or IP address');
    }
    if (!/^\d+$/u.test(portValue) || port < 1 || port > 65535) {
      throw new Error('POSTGRES_PORT must be an integer between 1 and 65535');
    }

    this.pool = new Pool({
      database,
      user,
      password,
      host,
      port,
      connectionTimeoutMillis: DATABASE_TIMEOUT_MS,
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
