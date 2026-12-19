import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';

describe('AppController (e2e)', () => {
  let app: NestFastifyApplication;
  const checkPostgis = vi.fn<DatabaseService['checkPostgis']>();

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DatabaseService)
      .useValue({ checkPostgis })
      .compile();

    app = moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  it('/ (GET)', async () => {
    const response = await app.inject({ method: 'GET', url: '/' });

    expect(response.statusCode).toBe(200);
    expect(response.payload).toBe('Hello World!');
  });

  it('/health (GET) returns 200 when PostGIS is reachable', async () => {
    checkPostgis.mockResolvedValueOnce(undefined);

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it.each(['connection refused', 'PostGIS function is missing'])(
    '/health (GET) returns 503 when the check fails: %s',
    async (message) => {
      checkPostgis.mockRejectedValueOnce(new Error(message));

      const response = await app.inject({ method: 'GET', url: '/health' });

      expect(response.statusCode).toBe(503);
      expect(response.json()).toEqual({ status: 'unavailable' });
    },
  );

  afterAll(async () => {
    await app?.close();
  });
});
