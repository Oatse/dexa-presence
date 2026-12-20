import 'reflect-metadata';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { Controller, Get, INestApplication, Module, Req } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import type { Options } from 'pino-http';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { requireEnv } from '../src/common/config';
import { logging } from '../src/common/logging';
import { PrismaService } from '../src/prisma.service';

@Controller('probe')
class ProbeController {
  @Get()
  probe(@Req() req: Request) {
    return { requestId: req.id };
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

describe('attendance internal boundary', () => {
  let app: INestApplication<Server>;
  let logs = '';
  const query = jest.fn().mockResolvedValue([{ result: 1 }]);
  const findMany = jest.fn().mockResolvedValue([]);
  const findUnique = jest.fn().mockResolvedValue(null);
  const secret = 'fictional-attendance-internal-secret-123456';
  beforeAll(async () => {
    process.env.ATTENDANCE_INTERNAL_SECRET = secret;
    process.env.PHOTO_DIR = '/nonexistent-photo-dir';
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
      imports: [AppModule.register(), ProbeModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        $queryRaw: query,
        attendance: { findUnique, findMany },
        attendanceEvidence: { findUnique: jest.fn().mockResolvedValue(null) },
      })
      .compile();
    app = module.createNestApplication<INestApplication<Server>>();
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });

  it('fails fast on empty configuration', () => {
    process.env.EMPTY_TEST = ' ';
    expect(() => requireEnv('EMPTY_TEST')).toThrow(
      'Missing environment variable',
    );
    delete process.env.EMPTY_TEST;
    expect(() => requireEnv('EMPTY_TEST')).toThrow();
  });
  it('rejects missing, wrong-length and equal-length wrong tokens', async () => {
    await request(app.getHttpServer()).get('/health').expect(401);
    await request(app.getHttpServer())
      .get('/health')
      .set('X-Internal-Token', 'wrong')
      .expect(401);
    await request(app.getHttpServer())
      .get('/health')
      .set('X-Internal-Token', 'x'.repeat(secret.length))
      .expect(401);
    await request(app.getHttpServer()).get('/probe').expect(401);
  });
  it('accepts its configured token', async () => {
    await request(app.getHttpServer())
      .get('/health')
      .set('X-Internal-Token', secret)
      .expect(200, { status: 'ok', service: 'attendance' });
  });
  it('returns 503 naming the service when the database query fails', async () => {
    query.mockRejectedValueOnce(new Error('database stopped'));
    const down = await request(app.getHttpServer())
      .get('/health')
      .set('X-Internal-Token', secret)
      .expect(503);
    expect((down.body as { message: string }).message).toBe(
      'Attendance database unavailable',
    );
    await request(app.getHttpServer())
      .get('/health')
      .set('X-Internal-Token', secret)
      .expect(200);
  });
  it('keeps a valid UUID as req.id and response header, replacing invalid IDs', async () => {
    const id = randomUUID();
    const valid = await request(app.getHttpServer())
      .get('/probe')
      .set('X-Internal-Token', secret)
      .set('X-Request-Id', id)
      .expect(200);
    expect(valid.headers['x-request-id']).toBe(id);
    expect(valid.body as { requestId: string }).toEqual({ requestId: id });
    const invalid = await request(app.getHttpServer())
      .get('/probe')
      .set('X-Internal-Token', secret)
      .set('X-Request-Id', 'forged')
      .expect(200);
    const replacement = (invalid.body as { requestId: string }).requestId;
    expect(replacement).toMatch(/^[0-9a-f-]{36}$/);
    expect(invalid.headers['x-request-id']).toBe(replacement);
    expect(logs).toContain(id);
  });
  it('redacts credentials without logging bodies', async () => {
    logs = '';
    await request(app.getHttpServer())
      .get('/health')
      .set('X-Internal-Token', secret)
      .set('Authorization', 'Bearer private-auth')
      .set('X-Attendance-Location', 'private-location-coordinate')
      .set('Cookie', 'private-cookie')
      .send({ password: 'private-body' })
      .expect(200);
    expect(logs).toContain('[Redacted]');
    for (const value of [
      secret,
      'private-auth',
      'private-location-coordinate',
      'private-cookie',
      'private-body',
    ])
      expect(logs).not.toContain(value);
  });
  it('reads the actor only from its header and requires actor, key and JPEG body', async () => {
    const actor = randomUUID();
    const today = await request(app.getHttpServer())
      .get('/internal/attendances/today')
      .set('X-Internal-Token', secret)
      .set('X-Actor-Employee-Id', actor)
      .expect(200);
    expect(today.body).toMatchObject({ status: 'BELUM_ABSEN' });
    expect(findUnique).toHaveBeenCalledWith({
      where: {
        employeeId_workDate: {
          employeeId: actor,
          workDate: expect.any(Date) as Date,
        },
      },
    });
    await request(app.getHttpServer())
      .get('/internal/attendances/today')
      .set('X-Internal-Token', secret)
      .expect(400);
    const post = (headers: Record<string, string>, type = 'image/jpeg') =>
      request(app.getHttpServer())
        .post('/internal/attendances/check-in')
        .set({ 'X-Internal-Token': secret, 'Content-Type': type, ...headers })
        .send(Buffer.from([0xff, 0xd8, 0xff]));
    await post({ 'Idempotency-Key': randomUUID() }).expect(400);
    await post({ 'X-Actor-Employee-Id': actor }).expect(400);
    await post(
      { 'X-Actor-Employee-Id': actor, 'Idempotency-Key': randomUUID() },
      'application/octet-stream',
    ).expect(400);
    await request(app.getHttpServer())
      .post('/internal/attendances/check-in')
      .set('X-Actor-Employee-Id', actor)
      .expect(401);
  });
  it.each(['check-in', 'check-out'])(
    'parses raw JPEGs and requires submission fields for %s',
    async (action) => {
      const post = () =>
        request(app.getHttpServer())
          .post(`/internal/attendances/${action}`)
          .set('X-Internal-Token', secret)
          .set('Content-Type', 'image/jpeg');
      await post()
        .set('Idempotency-Key', randomUUID())
        .send(Buffer.from([0xff, 0xd8, 0xff]))
        .expect(400);
      await post()
        .set('X-Actor-Employee-Id', randomUUID())
        .send(Buffer.from([0xff, 0xd8, 0xff]))
        .expect(400);
      const parsed = await post()
        .set(
          'X-Attendance-Location',
          '{"latitude":0,"longitude":0,"accuracyM":0}',
        )
        .set('X-Actor-Employee-Id', randomUUID())
        .set('Idempotency-Key', randomUUID())
        .send(Buffer.from([0xff, 0xd8, 0xff]));
      expect(parsed.status).toBe(action === 'check-in' ? 415 : 409);
      expect(parsed.body).toMatchObject({
        code: action === 'check-in' ? 'UNSUPPORTED_IMAGE' : 'NOT_CHECKED_IN',
      });
    },
  );

  it.each(['check-in', 'check-out'])(
    'requires the location header before %s reaches storage',
    async (action) => {
      findUnique.mockClear();
      const response = await request(app.getHttpServer())
        .post(`/internal/attendances/${action}`)
        .set('X-Internal-Token', secret)
        .set('Content-Type', 'image/jpeg')
        .set('X-Actor-Employee-Id', randomUUID())
        .set('Idempotency-Key', randomUUID())
        .send(Buffer.from([0xff, 0xd8, 0xff]))
        .expect(400);
      expect(response.body).toMatchObject({ code: 'LOCATION_REQUIRED' });
      expect(findUnique).not.toHaveBeenCalled();
    },
  );

  it.each(['check-in', 'check-out'])(
    'revalidates the location header before %s reaches policy or storage',
    async (action) => {
      const post = (location: string) =>
        request(app.getHttpServer())
          .post(`/internal/attendances/${action}`)
          .set('X-Internal-Token', secret)
          .set('Content-Type', 'image/jpeg')
          .set('X-Actor-Employee-Id', randomUUID())
          .set('Idempotency-Key', randomUUID())
          .set('X-Attendance-Location', location)
          .send(Buffer.from([0xff, 0xd8, 0xff]));
      for (const location of [
        'null',
        '{"latitude":"1","longitude":0,"accuracyM":0}',
        '{}'.padEnd(1025),
      ]) {
        const response = await post(location).expect(400);
        expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
        expect(response.text).not.toContain('latitude');
      }
      await post('{"latitude":0,"longitude":0,"accuracyM":0}').expect(
        action === 'check-in' ? 415 : 409,
      );
    },
  );

  it('requires a bounded UUID array for the internal today batch', async () => {
    const batch = (body: object) =>
      request(app.getHttpServer())
        .post('/internal/attendances/today/batch')
        .set('X-Internal-Token', secret)
        .send(body);
    for (const body of [
      {},
      { employeeIds: 'wrong' },
      { employeeIds: ['not-a-uuid'] },
      { employeeIds: [null] },
      { employeeIds: Array.from({ length: 101 }, () => randomUUID()) },
    ])
      await batch(body).expect(400);
    expect(findMany).not.toHaveBeenCalled();
    const employeeIds = Array.from({ length: 100 }, () => randomUUID());
    const response = await batch({ employeeIds }).expect(200);
    expect(response.body).toMatchObject({ rows: [] });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          employeeId: { in: employeeIds },
          workDate: expect.any(Date) as Date,
        },
      }),
    );
    await batch({ employeeIds: [] }).expect(200);
    await request(app.getHttpServer())
      .post('/internal/attendances/today/batch')
      .send({ employeeIds: [] })
      .expect(401);
  });
});
