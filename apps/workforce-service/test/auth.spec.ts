import 'reflect-metadata';
import { createHash } from 'node:crypto';
import type { Server } from 'node:http';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Algorithm, hash, verify } from '@node-rs/argon2';
import type {
  InternalLoginResult,
  InternalResolveResult,
} from '@dexa/contracts';
import request from 'supertest';
import type { Options } from 'pino-http';
import { logging } from '../src/common/logging';
import { AppModule } from '../src/app.module';
import type { Prisma } from '../src/generated/prisma/client';
import { AuthRedis } from '../src/modules/auth/auth.redis';
import { PrismaService } from '../src/prisma.service';

type Account = Prisma.AccountGetPayload<{ include: { employee: true } }>;

class MemoryRedis {
  now = 0;
  values = new Map<string, { value: string; expires: number }>();
  get(key: string) {
    const item = this.values.get(key);
    if (item && item.expires > this.now) return Promise.resolve(item.value);
    this.values.delete(key);
    return Promise.resolve(null);
  }
  set(key: string, value: string, _ex: string, seconds: number) {
    this.values.set(key, { value, expires: this.now + seconds });
    return Promise.resolve('OK');
  }
  del(key: string) {
    return Promise.resolve(Number(this.values.delete(key)));
  }
  ttl(key: string) {
    return Promise.resolve(
      (this.values.get(key)?.expires ?? this.now - 2) - this.now,
    );
  }
  async eval(_script: string, _keys: number, key: string) {
    const current = Number(await this.get(key));
    this.values.set(key, {
      value: String(current + 1),
      expires: current ? this.values.get(key)!.expires : this.now + 900,
    });
    return current + 1;
  }
}

describe('workforce authentication', () => {
  let app: INestApplication<Server>;
  let account: Account;
  let passwordHash: string;
  const password = 'synthetic-password';
  const secret = 'synthetic-workforce-secret';
  const redis = new MemoryRedis();
  const findFirst = jest.fn<
    Promise<Account | null>,
    [Prisma.AccountFindFirstArgs]
  >();
  const findUnique = jest.fn<
    Promise<Account | null>,
    [Prisma.AccountFindUniqueArgs]
  >();
  const update = jest.fn<Promise<Account>, [Prisma.AccountUpdateArgs]>();
  const updateMany = jest.fn<
    Promise<{ count: number }>,
    [Prisma.AccountUpdateManyArgs]
  >();
  const tx = {
    account: { updateMany, findUniqueOrThrow: () => Promise.resolve(account) },
  };
  const transaction = jest.fn(
    async (operation: (client: typeof tx) => Promise<Account>) => operation(tx),
  );

  function post(action: string, body: object) {
    return request(app.getHttpServer())
      .post(`/internal/auth/${action}`)
      .set('X-Internal-Token', secret)
      .send(body);
  }
  async function login(identifier = 'EMP-2') {
    const response = await post('login', { identifier, password }).expect(200);
    return response.body as InternalLoginResult;
  }
  function key(token: string) {
    return `session:${createHash('sha256').update(token).digest('hex')}`;
  }

  beforeAll(async () => {
    logging.pinoHttp = { ...(logging.pinoHttp as Options), enabled: false };
    passwordHash = await hash(password, { algorithm: Algorithm.Argon2id });
    process.env.WORKFORCE_INTERNAL_SECRET = secret;
    const module = await Test.createTestingModule({
      imports: [AppModule.register()],
    })
      .overrideProvider(PrismaService)
      .useValue({
        account: { findFirst, findUnique, update },
        $transaction: transaction,
      })
      .overrideProvider(AuthRedis)
      .useValue({ client: redis })
      .compile();
    app = module.createNestApplication<INestApplication<Server>>({
      logger: false,
    });
    await app.init();
  });
  beforeEach(() => {
    redis.values.clear();
    redis.now = 0;
    account = {
      id: 'account-id',
      employeeId: 'employee-id',
      passwordHash,
      role: 'EMPLOYEE',
      mustChangePassword: false,
      passwordChangedAt: null,
      lastLoginAt: null,
      sessionVersion: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
      employee: {
        id: 'employee-id',
        employeeNumber: 2,
        fullName: 'Synthetic Employee',
        workEmail: 'budi@example.com',
        departmentId: 'department-id',
        jobTitle: 'Staff',
        joinDate: new Date('2026-12-21T00:00:00.000Z'),
        status: 'ACTIVE',
        deactivatedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    };
    jest.clearAllMocks();
    findFirst.mockImplementation((args) => {
      const where = args.where?.employee;
      return Promise.resolve(
        where &&
          (('employeeNumber' in where && where.employeeNumber === 2) ||
            ('workEmail' in where && where.workEmail === 'budi@example.com'))
          ? account
          : null,
      );
    });
    findUnique.mockImplementation(() => Promise.resolve(account));
    update.mockImplementation(() => Promise.resolve(account));
    updateMany.mockImplementation((args) => {
      if (
        args.where?.sessionVersion !== account.sessionVersion ||
        account.employee.status !== 'ACTIVE'
      )
        return Promise.resolve({ count: 0 });
      account = {
        ...account,
        passwordHash: args.data.passwordHash as string,
        mustChangePassword: false,
        passwordChangedAt: new Date(),
        sessionVersion: account.sessionVersion + 1,
      };
      return Promise.resolve({ count: 1 });
    });
  });
  afterAll(async () => app.close());

  it.each(['emp-000002', 'EMP-2', ' BuDi@EXAMPLE.COM '])(
    'logs in with %s, issues only a hashed Redis key and updates last login',
    async (identifier) => {
      const result = await login(identifier);
      expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(result.actor).toMatchObject({
        nik: 'EMP-000002',
        fullName: 'Synthetic Employee',
        joinDate: '2026-12-21',
        role: 'EMPLOYEE',
      });
      expect(result.actor.csrfToken).not.toBe(result.token);
      expect(redis.values.has(key(result.token))).toBe(true);
      expect([...redis.values.keys()]).not.toContain(`session:${result.token}`);
      expect(update).toHaveBeenCalledWith({
        where: { employeeId: account.employeeId },
        data: { lastLoginAt: expect.any(Date) as Date },
      });
    },
  );

  it('returns identical failures for unknown, wrong and inactive accounts, including huge NIKs', async () => {
    const wrong = await post('login', {
      identifier: 'EMP-2',
      password: 'wrong',
    }).expect(401);
    const unknown = await post('login', {
      identifier: 'unknown@example.com',
      password,
    }).expect(401);
    const huge = await post('login', {
      identifier: `EMP-${'9'.repeat(200)}`,
      password,
    }).expect(401);
    account.employee.status = 'INACTIVE';
    const inactive = await post('login', {
      identifier: 'EMP-2',
      password,
    }).expect(401);
    expect(wrong.body as object).toEqual({ code: 'INVALID_CREDENTIALS' });
    expect(unknown.body as object).toEqual(wrong.body as object);
    expect(inactive.body as object).toEqual(wrong.body as object);
    expect(huge.body as object).toEqual(wrong.body as object);
    const keys = [...redis.values.keys()];
    expect(keys).toContain('auth:fail:employee-id');
    expect(
      keys.filter((key) => /^auth:fail:unknown:[0-9a-f]{64}$/.test(key)),
    ).toHaveLength(2);
  });

  it('locks unknown identifiers like real accounts so 429 reveals nothing', async () => {
    for (let n = 0; n < 5; n++)
      await post('login', {
        identifier: 'ghost@example.com',
        password,
      }).expect(401);
    const blocked = await post('login', {
      identifier: 'ghost@example.com',
      password,
    }).expect(429);
    expect((blocked.body as { code: string }).code).toBe('RATE_LIMITED');
  });

  it('blocks attempt six even with a valid password, keeps first-failure expiry, and unlocks after 15 minutes', async () => {
    for (let n = 0; n < 5; n++) {
      await post('login', { identifier: 'EMP-2', password: 'wrong' }).expect(
        401,
      );
      redis.now += 10;
    }
    const blocked = await post('login', {
      identifier: 'EMP-2',
      password,
    }).expect(429);
    expect(blocked.body as object).toEqual({
      code: 'RATE_LIMITED',
      retryAfter: 850,
    });
    redis.now = 901;
    await login();
    expect(await redis.get('auth:fail:employee-id')).toBeNull();
  });

  it('clears the failure counter on success and never extends the absolute 12-hour TTL', async () => {
    await post('login', { identifier: 'EMP-2', password: 'wrong' }).expect(401);
    const result = await login();
    expect(await redis.get('auth:fail:employee-id')).toBeNull();
    expect(await redis.ttl(key(result.token))).toBe(43200);
    redis.now += 100;
    await post('resolve', { token: result.token }).expect(200);
    expect(await redis.ttl(key(result.token))).toBe(43100);
    redis.now = 43201;
    await post('resolve', { token: result.token }).expect(401);
  });

  it('checks missing accounts, active status and session version on every resolve', async () => {
    const result = await login();
    const resolved = await post('resolve', { token: result.token }).expect(200);
    expect(resolved.body).toMatchObject({ joinDate: '2026-12-21' });
    account.employee.status = 'INACTIVE';
    await post('resolve', { token: result.token }).expect(401);
    account.employee.status = 'ACTIVE';
    account.sessionVersion++;
    await post('resolve', { token: result.token }).expect(401);
    account.sessionVersion--;
    findUnique.mockResolvedValueOnce(null);
    await post('resolve', { token: result.token }).expect(401);
    expect(findUnique).toHaveBeenCalledTimes(4);
  });

  it('rotates sessions and csrf, atomically increments the version, and revokes every old session', async () => {
    account.mustChangePassword = true;
    const first = await login();
    const other = await login();
    expect(first.actor.mustChangePassword).toBe(true);
    const response = await post('password', {
      token: first.token,
      currentPassword: password,
      newPassword: 'replacement-password',
    }).expect(200);
    const result = response.body as InternalLoginResult;
    expect(result.token).not.toBe(first.token);
    expect(result.actor.csrfToken).not.toBe(first.actor.csrfToken);
    expect(result.actor.mustChangePassword).toBe(false);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          sessionVersion: { increment: 1 },
          passwordChangedAt: expect.any(Date) as Date,
        }) as object,
      }),
    );
    expect(account.sessionVersion).toBe(1);
    expect(await verify(account.passwordHash, 'replacement-password')).toBe(
      true,
    );
    expect(await redis.get(key(first.token))).toBeNull();
    await post('resolve', { token: first.token }).expect(401);
    await post('resolve', { token: other.token }).expect(401);
    const resolved = await post('resolve', { token: result.token }).expect(200);
    expect((resolved.body as InternalResolveResult).mustChangePassword).toBe(
      false,
    );
  });

  it.each(['short', 'x'.repeat(129), password])(
    'rejects weak or unchanged new passwords',
    async (newPassword) => {
      const result = await login();
      await post('password', {
        token: result.token,
        currentPassword: password,
        newPassword,
      }).expect(400, { code: 'WEAK_PASSWORD' });
      expect(transaction).not.toHaveBeenCalled();
      await post('resolve', { token: result.token }).expect(200);
    },
  );

  it('lets at most five of ten concurrent wrong logins reach password verification', async () => {
    const statuses = await Promise.all(
      Array.from({ length: 10 }, () =>
        post('login', { identifier: 'EMP-2', password: 'wrong-password' }),
      ),
    ).then((responses) => responses.map((response) => response.status));
    expect(statuses.filter((status) => status === 401)).toHaveLength(5);
    expect(statuses.filter((status) => status === 429)).toHaveLength(5);
  });

  it('locks password change after five wrong current passwords', async () => {
    const result = await login();
    for (let n = 0; n < 5; n++)
      await post('password', {
        token: result.token,
        currentPassword: 'wrong-password',
        newPassword: 'AnotherFictional!2026',
      }).expect(401, { code: 'INVALID_CREDENTIALS' });
    const blocked = await post('password', {
      token: result.token,
      currentPassword: password,
      newPassword: 'AnotherFictional!2026',
    }).expect(429);
    expect((blocked.body as { code: string }).code).toBe('RATE_LIMITED');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('requires the current password and handles a concurrent version bump without overwriting it', async () => {
    const result = await login();
    await post('password', {
      token: result.token,
      currentPassword: 'wrong',
      newPassword: 'replacement-password',
    }).expect(401);
    expect(transaction).not.toHaveBeenCalled();
    updateMany.mockResolvedValueOnce({ count: 0 });
    await post('password', {
      token: result.token,
      currentPassword: password,
      newPassword: 'replacement-password',
    }).expect(401);
    expect(account.passwordHash).toBe(passwordHash);
  });

  it('logs out idempotently and enforces internal auth and input validation', async () => {
    const result = await login();
    await post('logout', { token: result.token }).expect(204);
    await post('logout', { token: result.token }).expect(204);
    await post('resolve', { token: result.token }).expect(401);
    await request(app.getHttpServer())
      .post('/internal/auth/login')
      .send({ identifier: 'EMP-2', password })
      .expect(401);
    await post('login', {
      identifier: 'EMP-2',
      password,
      role: 'HR_ADMIN',
    }).expect(400, { code: 'VALIDATION_FAILED' });
    await post('resolve', { token: 'malformed' }).expect(400);
  });

  it('fails closed when MySQL or Redis fails and sanitizes dependency errors', async () => {
    findFirst.mockRejectedValueOnce(new Error('private database connection'));
    const response = await post('login', {
      identifier: 'EMP-2',
      password,
    }).expect(503);
    expect(response.text).not.toContain('private');
    const result = await login();
    const get = jest
      .spyOn(redis, 'get')
      .mockRejectedValueOnce(new Error('private redis command'));
    await post('resolve', { token: result.token }).expect(503);
    get.mockRestore();
  });
});
