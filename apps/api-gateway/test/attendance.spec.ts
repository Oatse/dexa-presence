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
  joinDate: '2020-01-01',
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

  let eligible: { data: object[]; meta: object };
  let batchFails = false;
  let workforceFails = false;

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
        if (req.url === '/internal/employees/batch') {
          res.end(
            JSON.stringify([
              {
                employeeId: actor.employeeId,
                nik: actor.nik,
                fullName: actor.fullName,
                department: 'Synthetic Department',
                status: 'ACTIVE',
              },
            ]),
          );
          return;
        }
        if (req.url?.startsWith('/internal/employees/eligible')) {
          res.statusCode = workforceFails ? 500 : 200;
          res.end(JSON.stringify(eligible));
          return;
        }
        if (req.url === '/internal/attendances/today/batch' && batchFails) {
          res.statusCode = 500;
          res.end('{}');
          return;
        }
        if (req.url?.includes('/evidences/') && reply.status === 200) {
          res.setHeader('Content-Type', 'image/jpeg');
          res.setHeader('Cache-Control', 'private, no-store');
          res.end(jpeg);
          return;
        }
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
    batchFails = false;
    workforceFails = false;
    eligible = {
      data: [
        {
          employeeId: actor.employeeId,
          nik: actor.nik,
          fullName: actor.fullName,
          department: 'Synthetic Department',
        },
      ],
      meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
    };
    reply = { status: 200, body: {} };
  });
  afterAll(async () => {
    await app.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  });

  const checkIn = (
    photo: Buffer | null = jpeg,
    idempotencyKey = key,
    action = 'check-in',
    withLocation = true,
  ) => {
    const req = request(app.getHttpServer())
      .post(`/api/v1/attendances/${action}`)
      .set('Origin', origin)
      .set('Cookie', `dp_session=${token}`)
      .set('X-CSRF-Token', csrf)
      .set('Idempotency-Key', idempotencyKey)
      .set('X-Actor-Employee-Id', 'forged-employee');
    if (withLocation)
      req.field('location', '{"latitude":0,"longitude":0,"accuracyM":0}');
    return photo ? req.attach('photo', photo, 'photo.jpg') : req;
  };

  it.each(['check-in', 'check-out'])(
    'requires location on %s even when the browser forges the internal header',
    async (action) => {
      const response = await checkIn(jpeg, key, action, false)
        .set(
          'X-Attendance-Location',
          '{"latitude":0,"longitude":0,"accuracyM":0}',
        )
        .expect(400);
      expect(response.body).toMatchObject({ code: 'LOCATION_REQUIRED' });
      expect(calls).toHaveLength(0);
    },
  );

  it.each(['check-in', 'check-out'])(
    'enforces the join date after input validation at WIB midnight for %s',
    async (action) => {
      jest.useFakeTimers({
        doNotFake: [
          'nextTick',
          'setImmediate',
          'setTimeout',
          'clearTimeout',
          'performance',
        ],
      });
      try {
        jest.setSystemTime(new Date('2026-12-20T16:59:59.999Z'));
        actor.joinDate = '2026-12-21';
        const location = '{"latitude":0,"longitude":0,"accuracyM":0}';
        expect(
          (
            await checkIn(jpeg, key, action, false)
              .field('location', location)
              .expect(409)
          ).body,
        ).toMatchObject({ code: 'NOT_YET_JOINED' });
        expect(
          (
            await checkIn(jpeg, key, action, false)
              .field('location', 'bad')
              .expect(400)
          ).body,
        ).toMatchObject({ code: 'VALIDATION_FAILED' });
        expect(
          (await checkIn(jpeg, key, action, false).expect(400)).body,
        ).toMatchObject({ code: 'LOCATION_REQUIRED' });
        expect(
          (await checkIn(null, key, action).expect(400)).body,
        ).toMatchObject({ code: 'VALIDATION_FAILED' });
        expect(calls).toHaveLength(0);
        jest.setSystemTime(new Date('2026-12-20T17:00:00.000Z'));
        reply = { status: 201, body: {} };
        await checkIn(jpeg, key, action, false)
          .field('location', location)
          .expect(201);
        expect(calls).toHaveLength(1);
      } finally {
        actor.joinDate = '2020-01-01';
        jest.useRealTimers();
      }
    },
  );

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

  it('forwards personal history query and only the resolved actor for either role', async () => {
    for (const role of ['EMPLOYEE', 'HR_ADMIN'] as const) {
      actor.role = role;
      calls = [];
      await request(app.getHttpServer())
        .get(
          '/api/v1/attendances/me?page=2&limit=5&from=2026-12-01&to=2026-12-18',
        )
        .set('Cookie', `dp_session=${token}`)
        .set('X-Actor-Employee-Id', 'forged')
        .expect(200, reply.body);
      expect(calls[0]!.path).toBe(
        '/internal/attendances/history?page=2&limit=5&from=2026-12-01&to=2026-12-18',
      );
      expect(calls[0]!.headers['x-actor-employee-id']).toBe(actor.employeeId);
    }
    await request(app.getHttpServer())
      .get('/api/v1/attendances/me?from=a&from=b')
      .set('Cookie', `dp_session=${token}`)
      .expect(400);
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

  it.each(['check-in', 'check-out'])(
    'canonicalizes location for %s, preserving JPEG bytes and ignoring a forged header',
    async (action) => {
      reply = { status: 201, body: {} };
      const raw =
        '{"accuracyM":12.345,"longitude":106.7990874,"latitude":-6.2550114}';
      const canonical =
        '{"latitude":-6.255011,"longitude":106.799087,"accuracyM":12.35,"altitudeM":null,"deviceCapturedAt":null}';
      await checkIn(jpeg, key, action, false)
        .set('X-Attendance-Location', 'forged-location')
        .field('location', raw)
        .expect(201);
      expect(calls[0]!.body).toEqual(jpeg);
      expect(calls[0]!.headers['x-attendance-location']).toBe(canonical);
      calls = [];
      await checkIn(jpeg, key, action, false)
        .set('X-Attendance-Location', canonical)
        .expect(400);
      expect(calls).toHaveLength(0);
      calls = [];
      await checkIn(jpeg, key, action, false)
        .field('location', raw.padEnd(1024))
        .expect(201);
      expect(calls[0]!.headers['x-attendance-location']).toBe(canonical);
    },
  );

  it.each(['check-in', 'check-out'])(
    'rejects malformed, duplicate, extra and oversized location parts on %s',
    async (action) => {
      const valid = '{"latitude":0,"longitude":0,"accuracyM":0}';
      for (const response of [
        await checkIn(jpeg, key, action, false).field('location', ''),
        await checkIn(jpeg, key, action, false).field('location', 'null'),
        await checkIn(jpeg, key, action, false).field(
          'location',
          '{"latitude":"1","longitude":0,"accuracyM":0}',
        ),
        await checkIn(jpeg, key, action, false).field(
          'location',
          valid.padEnd(1025),
        ),
        await checkIn(jpeg, key, action, false).field(
          'location',
          valid + 'é'.repeat(500),
        ),
        await checkIn(jpeg, key, action, false)
          .field('location', valid)
          .field('location', valid),
        await checkIn(jpeg, key, action, false).field(
          'location[latitude]',
          '1',
        ),
        await checkIn(jpeg, key, action, false).field('location[]', valid),
        await checkIn(jpeg, key, action, false).field('note', valid),
        await checkIn(jpeg, key, action, false)
          .field('location', valid)
          .field('actor', 'forged'),
      ]) {
        expect(response.status).toBe(400);
        expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
        expect(response.text).not.toContain('latitude');
      }
      expect(calls).toHaveLength(0);
    },
  );

  it('forwards checkout bytes and returns the checkout receipt', async () => {
    reply = {
      status: 201,
      body: {
        attendanceId: key,
        type: 'CHECK_OUT',
        occurredAt: '2026-12-18T10:00:00Z',
      },
    };
    await checkIn(jpeg, key.toUpperCase(), 'check-out').expect(201, reply.body);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      path: '/internal/attendances/check-out',
      body: jpeg,
      headers: {
        'content-type': 'image/jpeg',
        'idempotency-key': key,
        'x-actor-employee-id': actor.employeeId,
      },
    });
  });

  it('validates checkout uploads before forwarding', async () => {
    for (const response of [
      await checkIn(null, key, 'check-out'),
      await checkIn(jpeg, '', 'check-out'),
      await checkIn(jpeg, 'not-a-uuid', 'check-out'),
      await checkIn(jpeg, key, 'check-out').attach('photo', jpeg, 'second.jpg'),
      await checkIn(jpeg, key, 'check-out').field('note', 'extra'),
    ]) {
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    }
    expect(
      (await checkIn(Buffer.alloc(3 * 1024 * 1024 + 1), key, 'check-out'))
        .status,
    ).toBe(413);
    expect(calls).toHaveLength(0);
  });

  it('passes checkout conflicts through and maps storage failure to 503', async () => {
    for (const code of [
      'NOT_CHECKED_IN',
      'ALREADY_CHECKED_OUT',
      'IDEMPOTENCY_CONFLICT',
    ]) {
      reply = { status: 409, body: { code } };
      expect(
        (await checkIn(jpeg, key, 'check-out').expect(409)).body,
      ).toMatchObject({ code });
    }
    reply = { status: 500, body: { message: 'storage unavailable' } };
    expect(
      (await checkIn(jpeg, key, 'check-out').expect(503)).body,
    ).toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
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
  const get = (path: string) =>
    request(app.getHttpServer())
      .get(`/api/v1${path}`)
      .set('Cookie', `dp_session=${token}`);

  it('allows HR monitoring, blocks employees and checks forced password change first', async () => {
    const denied = await get('/monitoring/today')
      .set('X-Actor-Role', 'HR_ADMIN')
      .expect(403);
    expect(denied.body).toMatchObject({ code: 'FORBIDDEN' });
    expect(calls).toHaveLength(0);
    actor.mustChangePassword = true;
    expect((await get('/monitoring/today').expect(403)).body).toMatchObject({
      code: 'PASSWORD_CHANGE_REQUIRED',
    });
    actor.mustChangePassword = false;
    actor.role = 'HR_ADMIN';
    reply.body = { workDate: '2026-12-18', rows: [] };
    const response = await get('/monitoring/today').expect(200);
    expect(response.body).toEqual({
      ...eligible,
      workDate: '2026-12-18',
      data: [
        {
          ...eligible.data[0],
          attendanceId: null,
          status: 'BELUM_ABSEN',
          checkInAt: null,
          checkOutAt: null,
          durationSeconds: null,
          evidence: [],
          expiredEvidence: [],
        },
      ],
    });
    expect(calls.map((call) => call.path)).toEqual([
      '/internal/employees/eligible?page=1&limit=100',
      '/internal/attendances/today/batch',
    ]);
    expect(JSON.parse(calls[1]!.body.toString()) as unknown).toEqual({
      employeeIds: [actor.employeeId],
    });
  });

  it('merges submitted rows before public pagination and handles an empty roster', async () => {
    actor.role = 'HR_ADMIN';
    const row = {
      employeeId: actor.employeeId,
      attendanceId: key,
      status: 'SEDANG_BEKERJA',
      checkInAt: '2026-12-18T01:05:00.000Z',
      checkOutAt: null,
      durationSeconds: null,
      evidence: ['CHECK_IN'],
      expiredEvidence: [],
    };
    reply.body = { workDate: '2026-12-18', rows: [row] };
    expect(
      (await get('/monitoring/today?page=1&limit=5').expect(200)).body,
    ).toMatchObject({ data: [{ ...eligible.data[0], ...row }] });
    expect(calls[0]!.path).toBe(
      '/internal/employees/eligible?page=1&limit=100',
    );
    expect(
      (await get('/monitoring/today?page=2&limit=5').expect(200)).body,
    ).toMatchObject({ data: [], meta: { total: 1 } });
    eligible.data = [];
    calls = [];
    expect((await get('/monitoring/today').expect(200)).body).toMatchObject({
      data: [],
    });
    expect(calls).toHaveLength(2);
  });

  it('fails the whole page if either upstream fails', async () => {
    actor.role = 'HR_ADMIN';
    batchFails = true;
    const failed = await get('/monitoring/today').expect(503);
    expect(failed.body).toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
    expect(failed.body as object).not.toHaveProperty('data');
    batchFails = false;
    workforceFails = true;
    await get('/monitoring/today').expect(503);
  });

  it('maps unavailable Attendance to an explicit 503 on all reporting routes', async () => {
    actor.role = 'HR_ADMIN';
    batchFails = true;
    reply = { status: 500, body: {} };
    for (const path of [
      '/monitoring/today',
      '/monitoring/summary',
      '/attendances',
      `/attendances/${key}`,
    ]) {
      const response = await get(path).expect(503);
      expect(response.body).toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
      expect(response.body as object).not.toHaveProperty('data');
    }
  });

  it('forwards JPEG bytes with only the session actor and role', async () => {
    const response = await get(`/attendances/${key}/evidences/check-in`)
      .set('X-Actor-Role', 'HR_ADMIN')
      .set('X-Actor-Employee-Id', key)
      .expect(200);
    expect(response.body as Buffer).toEqual(jpeg);
    expect(response.headers).toMatchObject({
      'content-type': 'image/jpeg',
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    });
    expect(calls[0]!.path).toBe(
      `/internal/attendances/${key}/evidences/CHECK_IN`,
    );
    expect(calls[0]!.headers).toMatchObject({
      'x-actor-employee-id': actor.employeeId,
      'x-actor-role': 'EMPLOYEE',
    });
    expect(calls[0]!.headers.cookie).toBeUndefined();
    reply = {
      status: 404,
      body: { code: 'NOT_FOUND', storageKey: 'private-file' },
    };
    const missing = await get(`/attendances/${key}/evidences/check-out`).expect(
      404,
    );
    expect(missing.body).toMatchObject({ code: 'NOT_FOUND' });
    expect(missing.text).not.toContain('private-file');
  });

  it('marks attendance detail private and no-store', async () => {
    reply.body = {
      employeeId: actor.employeeId,
      checkInLocation: null,
      checkOutLocation: null,
    };
    const response = await get(`/attendances/${key}`).expect(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
  });

  it('rejects invalid evidence identifiers and types before the upstream call', async () => {
    for (const path of [
      `not-uuid/evidences/check-in`,
      `${key}/evidences/other`,
    ])
      expect(
        (await get(`/attendances/${path}`).expect(400)).body,
      ).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(calls).toHaveLength(0);
  });
});
