import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { createServer, IncomingHttpHeaders, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { Controller, Get, INestApplication, Req } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import type { Options } from 'pino-http';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { InternalClient } from '../src/clients/internal.client';
import { gatewayConfig } from '../src/common/config';
import { configureApp } from '../src/common/configure-app';
import { logging } from '../src/common/logging';
import { RedisHealth } from '../src/modules/health/redis.provider';

@Controller('probe')
class ProbeController {
  constructor(private readonly client: InternalClient) {}
  @Get()
  probe(@Req() req: Request & { id: string }) {
    return this.client.health('workforce', req.id);
  }
  @Get('error')
  error() {
    throw new Error('http://private-host:3001 secret-stack');
  }
}

type Problem = {
  type: string;
  title: string;
  status: number;
  detail: string;
  code: string;
  requestId: string;
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('gateway HTTP boundary', () => {
  let app: INestApplication<Server>;
  let workforce: Server;
  let attendance: Server;
  let headers: IncomingHttpHeaders[] = [];
  let delay = 0;
  let logs = '';
  const redis = {
    hit: () => Promise.resolve({ count: 1, ttl: 60 }),
    ping: jest.fn<Promise<void>, []>().mockResolvedValue(undefined),
  };
  const timeout = 120;
  async function stub(service: string) {
    const server = createServer((req, res) => {
      if (req.url === '/internal/auth/resolve') {
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            employeeId: 'test',
            nik: 'EMP-000002',
            fullName: 'Synthetic',
            joinDate: '2020-01-01',
            role: 'EMPLOYEE',
            mustChangePassword: false,
            csrfToken: 'test',
          }),
        );
        return;
      }
      headers.push(req.headers);
      const send = () => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ status: 'ok', service }));
      };
      if (delay && service === 'workforce') {
        const timer = setTimeout(send, delay);
        res.on('close', () => clearTimeout(timer));
      } else send();
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    return server;
  }
  async function stop(server: Server) {
    if (server.listening)
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
  }
  beforeAll(async () => {
    workforce = await stub('workforce');
    attendance = await stub('attendance');
    process.env.WORKFORCE_URL = `http://127.0.0.1:${(workforce.address() as AddressInfo).port}`;
    process.env.ATTENDANCE_URL = `http://127.0.0.1:${(attendance.address() as AddressInfo).port}`;
    process.env.WORKFORCE_INTERNAL_SECRET =
      'fictional-workforce-internal-secret-123456';
    process.env.ATTENDANCE_INTERNAL_SECRET =
      'fictional-attendance-internal-secret-123456';
    process.env.APP_ORIGINS = 'http://127.0.0.1:8080';
    process.env.REDIS_URL = 'redis://127.0.0.1:1';
    process.env.UPSTREAM_TIMEOUT_MS = String(timeout);
    logging.pinoHttp = [
      logging.pinoHttp as Options,
      new Writable({
        write(chunk: Buffer, _encoding, callback) {
          logs += chunk.toString();
          callback();
        },
      }),
    ];
    const module = await Test.createTestingModule({
      imports: [AppModule.register()],
      controllers: [ProbeController],
    })
      .overrideProvider(RedisHealth)
      .useValue(redis)
      .compile();
    app = module.createNestApplication<INestApplication<Server>>();
    configureApp(app);
    await app.init();
  });
  beforeEach(() => {
    delay = 0;
    headers = [];
    redis.ping.mockResolvedValue(undefined);
  });
  afterAll(async () => {
    await app.close();
    await stop(workforce);
    await stop(attendance);
  });

  it('validates bootstrap config and defaults the timeout', () => {
    delete process.env.UPSTREAM_TIMEOUT_MS;
    expect(gatewayConfig().timeout).toBe(3000);
    process.env.UPSTREAM_TIMEOUT_MS = '0';
    expect(() => gatewayConfig()).toThrow();
    process.env.UPSTREAM_TIMEOUT_MS = String(timeout);
    const original = process.env.WORKFORCE_URL;
    process.env.WORKFORCE_URL = ' ';
    expect(() => gatewayConfig()).toThrow();
    process.env.WORKFORCE_URL = 'file:///tmp';
    expect(() => gatewayConfig()).toThrow();
    process.env.WORKFORCE_URL = original;
  });
  it('checks both upstreams and Redis outside /api/v1, with trusted headers', async () => {
    const forged = randomUUID();
    const response = await request(app.getHttpServer())
      .get('/health')
      .set('X-Request-Id', forged)
      .set('X-Internal-Token', 'forged-secret')
      .set('Cookie', 'private-cookie')
      .set('Authorization', 'Bearer private-auth')
      .set('X-Attendance-Location', 'private-location-coordinate')
      .expect(200);
    expect(response.body as object).toEqual({
      status: 'ok',
      info: {
        redis: { status: 'up' },
        workforce: { status: 'up' },
        attendance: { status: 'up' },
      },
      error: {},
      details: {
        redis: { status: 'up' },
        workforce: { status: 'up' },
        attendance: { status: 'up' },
      },
    });
    expect(redis.ping).toHaveBeenCalled();
    const id = response.headers['x-request-id'] as string;
    expect(id).toMatch(uuid);
    expect(id).not.toBe(forged);
    expect(headers).toHaveLength(2);
    expect(headers.map((h) => h['x-internal-token']).sort()).toEqual(
      [
        process.env.WORKFORCE_INTERNAL_SECRET,
        process.env.ATTENDANCE_INTERNAL_SECRET,
      ].sort(),
    );
    for (const h of headers) {
      expect(h['x-request-id']).toBe(id);
      expect(h.cookie).toBeUndefined();
      expect(h.authorization).toBeUndefined();
    }
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    await request(app.getHttpServer()).get('/api/v1/health').expect(404);
  });
  it('reports Redis failure with standard Terminus body', async () => {
    redis.ping.mockRejectedValue(new Error('private-redis-host'));
    const response = await request(app.getHttpServer())
      .get('/health')
      .expect(503);
    expect(response.body as object).toMatchObject({
      status: 'error',
      details: { redis: { status: 'down' } },
    });
    expect(response.text).not.toContain('private-redis-host');
  });
  it('bounds health timeout and returns 503', async () => {
    delay = 1000;
    const start = Date.now();
    const response = await request(app.getHttpServer())
      .get('/health')
      .expect(503);
    expect(Date.now() - start).toBeLessThan(timeout + 800);
    expect(response.body as object).toMatchObject({
      status: 'error',
      details: { workforce: { status: 'down' } },
    });
  });
  it('maps timeout to a bounded, sanitized 504 problem', async () => {
    delay = 1000;
    const start = Date.now();
    const response = await request(app.getHttpServer())
      .get('/api/v1/probe')
      .set('Cookie', `dp_session=${'a'.repeat(43)}`)
      .set('X-Request-Id', randomUUID())
      .expect(504);
    expect(Date.now() - start).toBeLessThan(timeout + 800);
    const problem = response.body as Problem;
    expect(problem).toMatchObject({
      type: 'about:blank',
      title: 'Gateway Timeout',
      detail: 'Gateway Timeout',
      status: 504,
      code: 'UPSTREAM_TIMEOUT',
      requestId: response.headers['x-request-id'] as string,
    });
    expect(problem.requestId).toMatch(uuid);
    expect(response.headers['content-type']).toContain(
      'application/problem+json',
    );
    expect(response.text).not.toMatch(/127\.0\.0\.1|stack|ECONN/);
    expect(headers).toHaveLength(1);
  });
  it('returns safe 404 and 500 problems and redacts request secrets', async () => {
    logs = '';
    const response = await request(app.getHttpServer())
      .get('/api/v1/nope')
      .set('Cookie', 'private-cookie')
      .set('Authorization', 'Bearer private-auth')
      .set('X-Attendance-Location', 'private-location-coordinate')
      .set('X-Internal-Token', 'forged-secret')
      .send({ password: 'private-body' })
      .expect(404);
    expect(response.body as Problem).toMatchObject({
      code: 'NOT_FOUND',
      requestId: response.headers['x-request-id'] as string,
    });
    const error = await request(app.getHttpServer())
      .get('/api/v1/probe/error')
      .set('Cookie', `dp_session=${'a'.repeat(43)}`)
      .expect(500);
    expect(error.body as Problem).toMatchObject({
      code: 'INTERNAL_ERROR',
      requestId: error.headers['x-request-id'] as string,
    });
    expect(error.text).not.toContain('private-host');
    expect(logs).toContain('secret-stack');
    for (const value of [
      'private-cookie',
      'private-auth',
      'private-location-coordinate',
      'forged-secret',
      'private-body',
    ])
      expect(logs).not.toContain(value);
    expect(logs).toContain('[Redacted]');
  });
  it('returns health 503 and client 503 on a refused connection', async () => {
    await stop(workforce);
    const health = await request(app.getHttpServer())
      .get('/health')
      .expect(503);
    expect(health.body as object).toMatchObject({
      status: 'error',
      details: { workforce: { status: 'down' } },
    });
    const response = await request(app.getHttpServer())
      .get('/api/v1/probe')
      .set('Cookie', `dp_session=${'a'.repeat(43)}`)
      .expect(503);
    expect(response.body as Problem).toMatchObject({
      code: 'UPSTREAM_UNAVAILABLE',
      requestId: response.headers['x-request-id'] as string,
    });
    expect(response.text).not.toMatch(/127\.0\.0\.1|ECONN|stack/);
  });
});
