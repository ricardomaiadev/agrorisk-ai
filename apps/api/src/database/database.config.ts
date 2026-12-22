import { resolve } from 'node:path';
import type { ConfigService } from '@nestjs/config';

export const databaseEnvFilePath = resolve(
  import.meta.dirname,
  '../../../../.env',
);
export const DATABASE_TIMEOUT_MS = 2_000;

export function getDatabaseConnectionConfig(config: ConfigService) {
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

  return {
    database,
    user,
    password,
    host,
    port,
    connectionTimeoutMillis: DATABASE_TIMEOUT_MS,
  };
}
