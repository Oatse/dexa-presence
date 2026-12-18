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
const key = '3b241101-e2bb-4255-8caf-4136c566a962';
const actor: AuthResponse = {
  employeeId: '00000000-0000-4000-8000-000000000004',
  nik: 'EMP-000002',
  fullName: 'Synthetic Employee',
  role: 'EMPLOYEE',
  mustChangePassword: false,
  csrfToken: csrf,
};
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
type Call = { path: string; headers: IncomingHttpHeaders; body: Buffer };

describe('gateway attendance routes', () => {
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
    reply = { status: 200, body: {} };
  });
  afterAll(async () => {
    await app.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  });

  const checkIn = (photo: Buffer | null = jpeg, idempotencyKey = key) => {
    const req = request(app.getHttpServer())
      .post('/api/v1/attendances/check-in')
      .set('Origin', origin)
      .set('Cookie', `dp_session=${token}`)
      .set('X-CSRF-Token', csrf)
      .set('Idempotency-Key', idempotencyKey)
      .set('X-Actor-Employee-Id', 'forged-employee');
    return photo ? req.attach('photo', photo, 'photo.jpg') : req;
  };

  it('reads today for the session actor and ignores a browser actor header', async () => {
    reply.body = { workDate: '2026-12-18', status: 'BELUM_ABSEN' };
    await request(app.getHttpServer())
      .get('/api/v1/attendances/me/today')
      .set('Cookie', `dp_session=${token}`)
      .set('X-Actor-Employee-Id', 'forged-employee')
      .expect(200, reply.body);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.path).toBe('/internal/attendances/today');
    expect(calls[0]!.headers).toMatchObject({
      'x-actor-employee-id': actor.employeeId,
      'x-internal-token': 'synthetic-attendance-internal-secret',
      'x-request-id': expect.stringMatching(/^[a-f0-9-]{36}$/) as string,
    });
    expect(calls[0]!.headers.cookie).toBeUndefined();
  });

  it('forwards the photo bytes unchanged with the trusted internal headers', async () => {
    reply = {
      status: 201,
      body: {
        attendanceId: 'synthetic-attendance',
        type: 'CHECK_IN',
        occurredAt: '2026-12-18T01:00:00.000Z',
      },
    };
    await checkIn(jpeg, key.toUpperCase()).expect(201, reply.body);
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call!.path).toBe('/internal/attendances/check-in');
    expect(call!.body.equals(jpeg)).toBe(true);
    expect(call!.headers).toMatchObject({
      'content-type': 'image/jpeg',
      'idempotency-key': key,
      'x-actor-employee-id': actor.employeeId,
      'x-internal-token': 'synthetic-attendance-internal-secret',
    });
    for (const header of ['cookie', 'x-csrf-token', 'origin'])
      expect(call!.headers[header]).toBeUndefined();
  });

  it('requires CSRF before reading the upload', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/attendances/check-in')
      .set('Origin', origin)
      .set('Cookie', `dp_session=${token}`)
      .set('Idempotency-Key', key)
      .attach('photo', jpeg, 'photo.jpg')
      .expect(403);
    expect(response.body).toMatchObject({ code: 'CSRF_REJECTED' });
    expect(calls).toHaveLength(0);
  });

  it('rejects a missing photo, extra parts and a missing or non-v4 key', async () => {
    for (const response of [
      await checkIn(null),
      await checkIn(jpeg, ''),
      await checkIn(jpeg, 'not-a-uuid'),
      await checkIn(jpeg, '3b241101-e2bb-1255-8caf-4136c566a962'),
      await checkIn().attach('photo', jpeg, 'second.jpg'),
      await checkIn().field('note', 'extra'),
    ]) {
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    }
    expect(calls).toHaveLength(0);
  });

  it('stops at 3 MB with 413 FILE_TOO_LARGE and never calls Attendance', async () => {
    const response = await checkIn(Buffer.alloc(3 * 1024 * 1024 + 1, 1)).expect(
      413,
    );
    expect(response.body).toMatchObject({ code: 'FILE_TOO_LARGE' });
    expect(calls).toHaveLength(0);
    reply = { status: 201, body: {} };
    await checkIn(Buffer.alloc(3 * 1024 * 1024, 1)).expect(201);
  });

  it('passes known Attendance problems through and hides others', async () => {
    for (const [status, code] of [
      [409, 'ALREADY_CHECKED_IN'],
      [409, 'IDEMPOTENCY_CONFLICT'],
      [413, 'IMAGE_TOO_LARGE'],
      [415, 'UNSUPPORTED_IMAGE'],
    ] as const) {
      reply = { status, body: { code, message: 'private-upstream-detail' } };
      const response = await checkIn().expect(status);
      expect(response.body).toMatchObject({ code });
      expect(response.text).not.toContain('private-upstream-detail');
    }
    reply = { status: 500, body: { code: 'ALREADY_CHECKED_IN' } };
    await checkIn().expect(503);
  });
});
