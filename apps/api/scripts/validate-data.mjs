import { ConfigModule, ConfigService } from '@nestjs/config';
import pg from 'pg';
import {
  databaseEnvFilePath,
  getDatabaseConnectionConfig,
} from '../src/database/database.config.ts';
import { runDataQualityChecks } from '../src/datasets/datasets.quality.ts';

async function validateData() {
  await ConfigModule.forRoot({ envFilePath: databaseEnvFilePath });
  const client = new pg.Client(
    getDatabaseConnectionConfig(new ConfigService()),
  );

  try {
    await client.connect();
    await client.query('BEGIN READ ONLY');
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    const report = await runDataQualityChecks(client);
    await client.query('COMMIT');
    return report;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

try {
  const report = await validateData();
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.status === 'healthy' ? 0 : 1;
} catch {
  console.error('Data quality validation failed.');
  process.exitCode = 1;
}
