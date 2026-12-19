import { resolve } from 'node:path';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { runner } from 'node-pg-migrate';
import {
  databaseEnvFilePath,
  getDatabaseConnectionConfig,
} from '../src/database/database.config.ts';

const direction = process.argv[2];
if (direction !== 'up' && direction !== 'down') {
  throw new Error('Expected a migration direction: up or down');
}

await ConfigModule.forRoot({ envFilePath: databaseEnvFilePath });
const databaseUrl = getDatabaseConnectionConfig(new ConfigService());

try {
  const migrations = await runner({
    databaseUrl,
    dir: resolve(import.meta.dirname, '../migrations'),
    migrationsSchema: 'public',
    migrationsTable: 'pgmigrations',
    direction,
    ...(direction === 'down' ? { count: 1 } : {}),
    checkOrder: true,
    singleTransaction: true,
    log: () => {},
  });

  if (migrations.length === 0) {
    console.log('No migrations to run.');
  }
  for (const { name } of migrations) {
    console.log(`${direction === 'up' ? 'Applied' : 'Reverted'} ${name}`);
  }
} catch (error) {
  const code =
    typeof error?.code === 'string' && /^[A-Z0-9_]+$/u.test(error.code)
      ? ` (${error.code})`
      : '';
  console.error(`Migration ${direction} failed${code}.`);
  process.exitCode = 1;
}
