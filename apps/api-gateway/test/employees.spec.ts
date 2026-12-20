import 'reflect-metadata';
import { createServer, IncomingHttpHeaders, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AuthResponse } from '@dexa/contracts';
import type { Options } from 'pino-http';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import { logging } from '../src/common/logging';
import { RedisHealth } from '../src/modules/health/redis.provider';

const origin = 'http://127.0.0.1:8080';
const token = 'a'.repeat(43);
const csrf = 'synthetic-csrf';
const employeeId = '00000000-0000-4000-8000-000000000009';
const actor: AuthResponse = {
  employeeId: '00000000-0000-4000-8000-000000000004',
  nik: 'EMP-000002',
  fullName: 'Synthetic Employee',
  joinDate: '2020-01-01',
  role: 'EMPLOYEE',
  mustChangePassword: false,
  csrfToken: csrf,
};
type Call = { path: string; headers: IncomingHttpHeaders; body: Buffer };

describe('gateway employee routes', () => {
  let app: INestApplication<Server>;
  let upstream: Server;
  let calls: Call[];
  let reply: { status: number; body: object };

  beforeAll(async () => {
    upstream = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        res.setHeader('Content-Type', 'application/json');
        if (req.url === '/internal/auth/resolve') {
          res.end(JSON.stringify(actor));
          return;
        }
        calls.push({
          path: req.url ?? '',
          headers: req.headers,
          body: Buffer.concat(chunks),
        });
        res.statusCode = reply.status;
        res.end(JSON.stringify(reply.body));
      });
    });
    await new Promise<void>((resolve) =>
      upstream.listen(0, '127.0.0.1', resolve),
    );
    const url = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
    Object.assign(process.env, {
      WORKFORCE_URL: url,
      ATTENDANCE_URL: url,
      WORKFORCE_INTERNAL_SECRET: 'synthetic-workforce-internal-secret',
      ATTENDANCE_INTERNAL_SECRET: 'synthetic-attendance-internal-secret',
      REDIS_URL: 'redis://127.0.0.1:1',
      UPSTREAM_TIMEOUT_MS: '1000',
      APP_ORIGINS: origin,
    });
    logging.pinoHttp = [
      logging.pinoHttp as Options,
      new Writable({ write: (_chunk, _encoding, callback) => callback() }),
    ];
    const module = await Test.createTestingModule({
      imports: [AppModule.register()],
    })
      .overrideProvider(RedisHealth)
      .useValue({ hit: () => Promise.resolve({ count: 1, ttl: 60 }) })
      .compile();
    app = module.createNestApplication<INestApplication<Server>>({
      logger: false,
    });
    configureApp(app);
    await app.init();
  });
  beforeEach(() => {
    calls = [];
    actor.role = 'EMPLOYEE';
    actor.mustChangePassword = false;
    reply = { status: 200, body: {} };
  });
  afterAll(async () => {
    await app.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  });

  it('denies every employee directory route to regular employees', async () => {
    for (const [method, path] of [
      ['get', '/departments'],
      ['get', '/employees'],
      ['get', `/employees/${employeeId}`],
      ['post', '/employees'],
      ['patch', `/employees/${employeeId}`],
      ['delete', `/employees/${employeeId}`],
      ['post', `/employees/${employeeId}/activate`],
      ['post', `/employees/${employeeId}/reset-password`],
    ] as const) {
      const agent = request(app.getHttpServer());
      await agent[method](`/api/v1${path}`)
        .set('Cookie', `dp_session=${token}`)
        .set('Origin', origin)
        .set('X-CSRF-Token', csrf)
        .expect(403);
    }
    expect(calls).toHaveLength(0);
  });
  it('forwards HR reads and mutations with internal credentials and request ID', async () => {
    actor.role = 'HR_ADMIN';
    for (const [method, path, status] of [
      ['get', '/departments', 200],
      ['get', '/employees?q=42&status=ALL', 200],
      ['get', `/employees/${employeeId}`, 200],
      ['post', '/employees', 201],
      ['patch', `/employees/${employeeId}`, 200],
      ['delete', `/employees/${employeeId}`, 204],
      ['post', `/employees/${employeeId}/activate`, 200],
      ['post', `/employees/${employeeId}/reset-password`, 200],
    ] as const) {
      reply = { status, body: { synthetic: true } };
      const agent = request(app.getHttpServer());
      const response = await agent[method](`/api/v1${path}`)
        .set('Cookie', `dp_session=${token}`)
        .set('Origin', origin)
        .set('X-CSRF-Token', csrf)
        .send(
          method === 'post' || method === 'patch'
            ? { fullName: 'Synthetic' }
            : undefined,
        )
        .expect(status);
      const last = calls.at(-1)!;
      expect(last.path).toBe(`/internal${path}`);
      expect(last.headers['x-internal-token']).toBe(
        'synthetic-workforce-internal-secret',
      );
      expect(last.headers['x-request-id']).toBe(
        response.headers['x-request-id'],
      );
      expect(last.headers.cookie).toBeUndefined();
      if (method === 'patch' || (method === 'post' && path === '/employees'))
        expect(JSON.parse(last.body.toString())).toEqual({
          fullName: 'Synthetic',
        });
    }
  });
  it('enforces Origin and CSRF on HR mutations', async () => {
    actor.role = 'HR_ADMIN';
    await request(app.getHttpServer())
      .post('/api/v1/employees')
      .set('Cookie', `dp_session=${token}`)
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/v1/employees')
      .set('Cookie', `dp_session=${token}`)
      .set('Origin', origin)
      .expect(403);
    expect(calls).toHaveLength(0);
  });
  it.each([
    [400, 'VALIDATION_FAILED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [409, 'EMAIL_TAKEN'],
    [409, 'EMPLOYEE_INACTIVE'],
  ] as const)('preserves upstream %s %s', async (status, code) => {
    actor.role = 'HR_ADMIN';
    reply = { status, body: { code } };
    const response = await request(app.getHttpServer())
      .get(`/api/v1/employees/${employeeId}`)
      .set('Cookie', `dp_session=${token}`)
      .expect(status);
    expect(response.body).toMatchObject({ code });
  });
  it('rejects non-UUID ids before reaching Workforce', async () => {
    actor.role = 'HR_ADMIN';
    for (const id of ['eligible', 'not-a-uuid'])
      await request(app.getHttpServer())
        .get(`/api/v1/employees/${id}`)
        .set('Cookie', `dp_session=${token}`)
        .expect(400, /VALIDATION_FAILED/);
    expect(
      calls.filter((call) => call.path.startsWith('/internal/employees')),
    ).toHaveLength(0);
  });
});
