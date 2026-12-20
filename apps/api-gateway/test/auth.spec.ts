import 'reflect-metadata';
import { createServer, IncomingHttpHeaders, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { Controller, Get, INestApplication, Post, Req } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { HttpService } from '@nestjs/axios';
import type { AuthResponse, InternalLoginResult } from '@dexa/contracts';
import type { Response as TestResponse } from 'supertest';
import type { Options } from 'pino-http';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { GATEWAY_CONFIG, GatewayConfig } from '../src/common/config';
import { configureApp } from '../src/common/configure-app';
import { logging } from '../src/common/logging';
import type { AuthRequest } from '../src/common/session.guard';
import { RedisHealth } from '../src/modules/health/redis.provider';

@Controller('protected')
class ProtectedController {
  @Get()
  get(@Req() req: AuthRequest) {
    return { employeeId: req.actor.employeeId };
  }
  @Post()
  post() {
    return { ok: true };
  }
}

const origin = 'http://127.0.0.1:8080';
const firstToken = 'a'.repeat(43);
const nextToken = 'b'.repeat(43);
const firstCsrf = 'first-private-csrf';
const nextCsrf = 'next-private-csrf';
const baseActor: AuthResponse = {
  employeeId: 'synthetic-employee-id',
  nik: 'EMP-000002',
  fullName: 'Synthetic Employee',
  joinDate: '2020-01-01',
  role: 'EMPLOYEE',
  mustChangePassword: false,
  csrfToken: firstCsrf,
};
type Problem = { code: string; requestId: string; status: number };

function cookie(response: TestResponse) {
  const values = response.headers['set-cookie'] as unknown as string[];
  return values[0]!.split(';')[0]!;
}

describe('gateway authentication boundary', () => {
  let app: INestApplication<Server>;
  let workforce: Server;
  let config: GatewayConfig;
  let http: HttpService;
  let actor: AuthResponse;
  let token: string | undefined;
  let resolveStatus = 200;
  let loginStatus = 200;
  let resolveDelay = 0;
  let logs = '';
  let calls: { path: string; headers: IncomingHttpHeaders; body: object }[];
  let redisDown = false;
  const counts = new Map<string, number>();
  const redis = {
    ping: () => Promise.resolve(undefined),
    hit: jest.fn((key: string) => {
      if (redisDown) return Promise.reject(new Error('private-redis-host'));
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      return Promise.resolve({ count, ttl: 42 });
    }),
  };

  beforeAll(async () => {
    workforce = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as {
          token?: string;
        };
        calls.push({ path: req.url ?? '', headers: req.headers, body });
        const send = (status: number, value: object) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(value));
        };
        if (req.url === '/internal/auth/login') {
          if (loginStatus !== 200) {
            send(loginStatus, {
              code:
                loginStatus === 429 ? 'RATE_LIMITED' : 'INVALID_CREDENTIALS',
              retryAfter: 850,
              message: 'private-upstream-detail',
            });
          } else {
            token = firstToken;
            send(200, { token, actor } satisfies InternalLoginResult);
          }
        } else if (req.url === '/internal/auth/resolve') {
          const respond = () => {
            if (resolveStatus !== 200)
              send(resolveStatus, {
                code: 'UNAUTHENTICATED',
                message: 'private-upstream-detail',
              });
            else if (!token || body.token !== token)
              send(401, { code: 'UNAUTHENTICATED' });
            else send(200, actor);
          };
          if (resolveDelay) {
            const timer = setTimeout(respond, resolveDelay);
            res.on('close', () => clearTimeout(timer));
          } else respond();
        } else if (req.url === '/internal/auth/password') {
          token = nextToken;
          actor = { ...actor, mustChangePassword: false, csrfToken: nextCsrf };
          send(200, { token, actor } satisfies InternalLoginResult);
        } else if (req.url === '/internal/auth/logout') {
          token = undefined;
          res.statusCode = 204;
          res.end();
        } else send(404, {});
      });
    });
    await new Promise<void>((resolve) =>
      workforce.listen(0, '127.0.0.1', resolve),
    );
    process.env.WORKFORCE_URL = `http://127.0.0.1:${(workforce.address() as AddressInfo).port}`;
    process.env.ATTENDANCE_URL = process.env.WORKFORCE_URL;
    process.env.WORKFORCE_INTERNAL_SECRET =
      'synthetic-workforce-internal-secret';
    process.env.ATTENDANCE_INTERNAL_SECRET =
      'synthetic-attendance-internal-secret';
    process.env.REDIS_URL = 'redis://127.0.0.1:1';
    process.env.UPSTREAM_TIMEOUT_MS = '100';
    process.env.APP_ORIGINS = `${origin},http://localhost:8080`;
    process.env.COOKIE_SECURE = 'false';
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
      controllers: [ProtectedController],
    })
      .overrideProvider(RedisHealth)
      .useValue(redis)
      .compile();
    config = module.get<GatewayConfig>(GATEWAY_CONFIG);
    http = module.get(HttpService);
    app = module.createNestApplication<INestApplication<Server>>({
      logger: false,
    });
    configureApp(app);
    await app.init();
  });
  beforeEach(() => {
    actor = { ...baseActor };
    token = firstToken;
    resolveStatus = 200;
    loginStatus = 200;
    resolveDelay = 0;
    calls = [];
    counts.clear();
    redisDown = false;
    logs = '';
    config.cookieSecure = false;
    config.appOrigins = [origin, 'http://localhost:8080'];
    redis.hit.mockClear();
  });
  afterAll(async () => {
    await app.close();
    if (workforce.listening)
      await new Promise<void>((resolve, reject) =>
        workforce.close((err) => (err ? reject(err) : resolve())),
      );
  });

  function login(
    body: object = { identifier: 'EMP-2', password: 'private-password' },
  ) {
    return request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .send(body);
  }
  function me(session = firstToken) {
    return request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', `dp_session=${session}`);
  }

  it('returns a public identity and host-only HttpOnly cookie, never a token in the body', async () => {
    const response = await login().expect(200);
    expect(response.body as AuthResponse).toEqual(baseActor);
    expect(cookie(response)).toBe(`dp_session=${firstToken}`);
    const setCookie = (
      response.headers['set-cookie'] as unknown as string[]
    )[0]!;
    expect(setCookie).toContain('Max-Age=43200');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).not.toMatch(/Domain=|; Secure/);
    expect(response.headers['cache-control']).toBe('no-store');
    config.cookieSecure = true;
    const secure = await login().expect(200);
    expect((secure.headers['set-cookie'] as unknown as string[])[0]).toContain(
      '; Secure',
    );
  });

  it('resolves every protected request and only sends trusted internal headers', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/protected')
      .set('Cookie', `other=ignored; dp_session=${firstToken}`)
      .set('Authorization', 'Bearer private-auth')
      .set('X-Internal-Token', 'forged-secret')
      .set('X-Employee-Id', 'forged-employee')
      .set('X-Role', 'HR_ADMIN')
      .expect(200, { employeeId: baseActor.employeeId });
    await me().expect(200);
    await me().expect(200);
    expect(calls).toHaveLength(3);
    for (const call of calls) {
      expect(call.path).toBe('/internal/auth/resolve');
      expect(call.body).toEqual({ token: firstToken });
      expect(call.headers['x-internal-token']).toBe(
        process.env.WORKFORCE_INTERNAL_SECRET,
      );
      expect(call.headers['x-request-id']).toMatch(/^[a-f0-9-]{36}$/);
      for (const header of [
        'cookie',
        'authorization',
        'x-employee-id',
        'x-role',
        'x-csrf-token',
      ])
        expect(call.headers[header]).toBeUndefined();
    }
  });

  it('clears missing, malformed and rejected cookies with a safe 401', async () => {
    for (const supplied of [
      '',
      'dp_session=malformed',
      `dp_session=${'z'.repeat(43)}`,
    ]) {
      const response = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', supplied)
        .expect(401);
      expect(response.body as Problem).toMatchObject({
        code: 'UNAUTHENTICATED',
      });
      expect(
        (response.headers['set-cookie'] as unknown as string[])[0],
      ).toMatch(/dp_session=; Path=\/; Expires=Thu, 01 Jan 1970/);
    }
    expect(calls).toHaveLength(1);
  });

  it('restricts forced-change sessions, rotates cookie and csrf after password change, then rejects old cookies', async () => {
    actor.mustChangePassword = true;
    const identity = await me().expect(200);
    expect((identity.body as AuthResponse).mustChangePassword).toBe(true);
    const restricted = await request(app.getHttpServer())
      .get('/api/v1/protected')
      .set('Cookie', `dp_session=${firstToken}`)
      .expect(403);
    expect(restricted.body as Problem).toMatchObject({
      code: 'PASSWORD_CHANGE_REQUIRED',
    });
    const changed = await request(app.getHttpServer())
      .patch('/api/v1/auth/password')
      .set('Cookie', `dp_session=${firstToken}`)
      .set('Origin', origin)
      .set('X-CSRF-Token', firstCsrf)
      .send({
        currentPassword: 'private-password',
        newPassword: 'replacement-password',
      })
      .expect(200);
    expect(cookie(changed)).toBe(`dp_session=${nextToken}`);
    expect(changed.body as AuthResponse).toMatchObject({
      mustChangePassword: false,
      csrfToken: nextCsrf,
    });
    await me(firstToken).expect(401);
    await me(nextToken).expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/protected')
      .set('Cookie', cookie(changed))
      .expect(200);
  });

  it('requires an allowlisted Origin for login and every authenticated mutation', async () => {
    config.appOrigins.push('');
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'EMP-2', password: 'private-password' })
      .expect(403);
    for (const value of [
      '',
      'https://evil.example',
      `${origin}.evil.example`,
      'null',
    ]) {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('Origin', value)
        .send({ identifier: 'EMP-2', password: 'private-password' })
        .expect(403);
      expect(response.body as Problem).toMatchObject({ code: 'CSRF_REJECTED' });
      await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set('Origin', value)
        .set('Cookie', `dp_session=${firstToken}`)
        .set('X-CSRF-Token', firstCsrf)
        .expect(403);
    }
    expect(calls).toHaveLength(0);
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', 'http://localhost:8080')
      .send({ identifier: 'EMP-2', password: 'private-password' })
      .expect(200);
  });

  it('rejects missing or wrong csrf, including multipart, and accepts matching csrf', async () => {
    for (const csrf of ['', 'wrong', 'x'.repeat(firstCsrf.length)]) {
      const response = await request(app.getHttpServer())
        .post('/api/v1/protected')
        .set('Origin', origin)
        .set('Cookie', `dp_session=${firstToken}`)
        .set('X-CSRF-Token', csrf)
        .expect(403);
      expect(response.body as Problem).toMatchObject({ code: 'CSRF_REJECTED' });
    }
    await request(app.getHttpServer())
      .post('/api/v1/protected')
      .set('Origin', origin)
      .set('Cookie', `dp_session=${firstToken}`)
      .attach('photo', Buffer.from('synthetic'), 'photo.jpg')
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/v1/protected')
      .set('Origin', origin)
      .set('Cookie', `dp_session=${firstToken}`)
      .set('X-CSRF-Token', firstCsrf)
      .attach('photo', Buffer.from('synthetic'), 'photo.jpg')
      .expect(201);
  });

  it('logs out with a stale csrf token as long as the Origin is allowed', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Origin', origin)
      .set('Cookie', `dp_session=${firstToken}`)
      .set('X-CSRF-Token', 'stale-token-from-another-tab')
      .expect(204);
    await me().expect(401);
  });

  it('logs out with 204, clears the cookie, and rejects the previous session', async () => {
    actor.mustChangePassword = true;
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Origin', origin)
      .set('Cookie', `dp_session=${firstToken}`)
      .set('X-CSRF-Token', firstCsrf)
      .expect(204);
    expect(response.text).toBe('');
    expect(cookie(response)).toBe('dp_session=');
    await me().expect(401);
  });

  it('maps account lockout and invalid credentials to sanitized problems', async () => {
    loginStatus = 401;
    const failed = await login().expect(401);
    expect(failed.body as Problem).toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(failed.text).not.toContain('private-upstream-detail');
    loginStatus = 429;
    const blocked = await login().expect(429);
    expect(blocked.headers['retry-after']).toBe('850');
    expect(blocked.body as Problem).toMatchObject({ code: 'RATE_LIMITED' });
  });

  it('rejects invalid DTOs and untrusted fields without echoing values', async () => {
    for (const body of [
      {},
      { identifier: 2, password: 'private-password' },
      { identifier: 'EMP-2', password: '' },
      { identifier: 'EMP-2', password: 'private-password', role: 'HR_ADMIN' },
    ]) {
      const response = await login(body).expect(400);
      expect(response.body as Problem).toMatchObject({
        code: 'VALIDATION_FAILED',
      });
      expect(response.text).not.toMatch(/private-password|HR_ADMIN/);
    }
    await request(app.getHttpServer())
      .patch('/api/v1/auth/password')
      .set('Origin', origin)
      .set('Cookie', `dp_session=${firstToken}`)
      .set('X-CSRF-Token', firstCsrf)
      .send({ currentPassword: 'private-password', newPassword: 123 })
      .expect(400);
    expect(
      calls.filter((call) => call.path !== '/internal/auth/resolve'),
    ).toHaveLength(0);
  });

  it('enforces 10 login requests per IP and 300 global requests with Retry-After', async () => {
    for (let n = 0; n < 10; n++) await login().expect(200);
    const blocked = await login().expect(429);
    expect(blocked.headers['retry-after']).toBe('42');
    expect(blocked.body as Problem).toMatchObject({ code: 'RATE_LIMITED' });
    expect(calls).toHaveLength(10);
    counts.clear();
    for (let n = 0; n < 300; n++) await me().expect(200);
    await me().expect(429);
  });

  it('trusts only the last proxy hop for IP buckets and isolates different IPs', async () => {
    await login().set('X-Forwarded-For', '198.51.100.1, 192.0.2.2').expect(200);
    expect(redis.hit).toHaveBeenCalledWith('rl:login:192.0.2.2');
    await login().set('X-Forwarded-For', '192.0.2.3').expect(200);
    expect(counts.get('rl:login:192.0.2.3')).toBe(1);
  });

  it('fails global limits open with a warning, login limits closed, and never logs secrets', async () => {
    redisDown = true;
    await me().set('X-CSRF-Token', firstCsrf).expect(200);
    const response = await login().expect(503);
    expect(response.body as Problem).toMatchObject({
      code: 'UPSTREAM_UNAVAILABLE',
    });
    expect(logs).toContain('Global request limit unavailable');
    expect(logs).not.toContain('private-redis-host');
    redisDown = false;
    await login().set('X-CSRF-Token', firstCsrf).expect(200);
    for (const value of [firstToken, firstCsrf, 'private-password'])
      expect(logs).not.toContain(value);
  });

  it('returns 503 when name resolution cannot establish a connection before the deadline', async () => {
    const originalUrl = config.workforce.url;
    const originalLookup = http.axiosRef.defaults.lookup;
    config.workforce.url = 'http://workforce.invalid:3001';
    http.axiosRef.defaults.lookup = () => undefined;
    try {
      const response = await me().expect(503);
      expect(response.body as Problem).toMatchObject({
        code: 'UPSTREAM_UNAVAILABLE',
      });
    } finally {
      config.workforce.url = originalUrl;
      http.axiosRef.defaults.lookup = originalLookup;
    }
  });

  it('fails closed with 503/504 during resolution and preserves the cookie on outages', async () => {
    resolveStatus = 503;
    const response = await me().expect(503);
    expect(response.body as Problem).toMatchObject({
      code: 'UPSTREAM_UNAVAILABLE',
    });
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.text).not.toContain('private-upstream-detail');
    resolveStatus = 200;
    resolveDelay = 1000;
    await me().expect(504);
    resolveDelay = 0;
    await new Promise<void>((resolve, reject) =>
      workforce.close((err) => (err ? reject(err) : resolve())),
    );
    await me().expect(503);
  });
});
