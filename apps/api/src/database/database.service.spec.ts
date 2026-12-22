import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';
import { DatabaseService } from './database.service.js';

const pool = vi.hoisted(() => ({
  on: vi.fn(),
  query: vi.fn().mockResolvedValue(undefined),
  end: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('pg', () => ({
  Pool: vi.fn(
    class {
      on = pool.on;
      query = pool.query;
      end = pool.end;
    },
  ),
}));

const environment = {
  POSTGRES_DB: 'test_db',
  POSTGRES_USER: 'test_user',
  POSTGRES_PASSWORD: 'test_password',
  POSTGRES_HOST: '127.0.0.1',
  POSTGRES_PORT: '5432',
};

describe('DatabaseService', () => {
  it('reuses the pool for health checks and closes it on shutdown', async () => {
    const service = new DatabaseService(new ConfigService(environment));

    expect(Pool).toHaveBeenCalledOnce();
    expect(Pool).toHaveBeenCalledWith(
      expect.objectContaining({
        host: '127.0.0.1',
        port: 5432,
        connectionTimeoutMillis: 2_000,
        statement_timeout: 2_000,
        query_timeout: 2_000,
      }),
    );
    expect(pool.on).toHaveBeenCalledWith('error', expect.any(Function));

    await service.checkPostgis();
    await service.checkPostgis();
    expect(pool.query).toHaveBeenCalledTimes(2);
    expect(pool.query).toHaveBeenCalledWith('SELECT PostGIS_Version()');

    await service.onApplicationShutdown();
    expect(pool.end).toHaveBeenCalledOnce();
  });

  it.each([
    ['POSTGRES_DB', ''],
    ['POSTGRES_USER', ''],
    ['POSTGRES_PASSWORD', ''],
    ['POSTGRES_HOST', 'http://localhost'],
    ['POSTGRES_PORT', '1e3'],
    ['POSTGRES_PORT', '65536'],
  ])('rejects invalid %s (%j)', (key, value) => {
    const config = new ConfigService({ ...environment, [key]: value });

    expect(() => new DatabaseService(config)).toThrow(key);
  });

  it('passes a copy of readonly parameters to the pool and returns its result', async () => {
    const service = new DatabaseService(new ConfigService(environment));
    const params = Object.freeze(['RO']);
    const result = { rows: [{ state: 'RO' }] };
    pool.query.mockResolvedValueOnce(result);

    await expect(service.query('SELECT $1 AS state', params)).resolves.toBe(
      result,
    );
    expect(pool.query).toHaveBeenLastCalledWith('SELECT $1 AS state', ['RO']);
    expect(pool.query.mock.lastCall?.[1]).not.toBe(params);

    await service.query('SELECT 1');
    expect(pool.query).toHaveBeenLastCalledWith('SELECT 1', undefined);
  });
});
