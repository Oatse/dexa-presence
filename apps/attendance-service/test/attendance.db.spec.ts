import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConflictException } from '@nestjs/common';
import sharp from 'sharp';
import type { PinoLogger } from 'nestjs-pino';
import { PhotoRetentionService } from '../src/modules/attendance/photo-retention.service';
import { HistoryService } from '../src/modules/attendance/history.service';
import type { Prisma } from '../src/generated/prisma/client';
import { RecordsService } from '../src/modules/attendance/records.service';
import {
  parseLocation,
  type AttendanceLocation,
} from '../src/modules/attendance/location';
import { AttendanceService } from '../src/modules/attendance/attendance.service';
import { LocalPhotoStore } from '../src/modules/storage/local-photo.store';
import { PrismaService } from '../src/prisma.service';

const url = process.env.ATTENDANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

const yesterdayMorning = new Date('2026-12-17T01:00:00.000Z');
const yesterdayEvening = new Date('2026-12-17T10:00:00.000Z');
const todayMorning = new Date('2026-12-18T01:00:00.000Z');
const todayEvening = new Date('2026-12-18T10:00:00.000Z');

async function conflictCode(action: Promise<unknown>) {
  const error = await action.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ConflictException);
  return ((error as ConflictException).getResponse() as { code: string }).code;
}

suite('attendance writes on MySQL (ATTENDANCE_TEST_DATABASE_URL)', () => {
  let prisma: PrismaService;
  let service: AttendanceService;
  let employeeId: string;
  let photoDir: string;
  let photo: Buffer;
  let photos: LocalPhotoStore;
  let clock = todayMorning;

  beforeAll(async () => {
    if (!url?.includes('attendance_shadow'))
      throw new Error(
        'ATTENDANCE_TEST_DATABASE_URL must target attendance_shadow',
      );
    process.env.DATABASE_URL = url;
    photoDir = await mkdtemp(join(tmpdir(), 'dexa-photos-'));
    process.env.PHOTO_DIR = photoDir;
    prisma = new PrismaService();
    await prisma.$connect();
    photos = new LocalPhotoStore();
    service = new AttendanceService(prisma, photos, () => clock);
    photo = await sharp({
      create: { width: 64, height: 48, channels: 3, background: '#2a6' },
    })
      .jpeg()
      .toBuffer();
  });
  afterAll(async () => {
    await prisma.$disconnect();
    await rm(photoDir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    jest.restoreAllMocks();
    await prisma.$executeRawUnsafe('DELETE FROM attendance_evidences');
    await prisma.$executeRawUnsafe('DELETE FROM attendances');
    for (const file of await readdir(photoDir)) await rm(join(photoDir, file));
    employeeId = randomUUID();
    clock = todayMorning;
  });

  const files = () => readdir(photoDir);
  const checkIn = (
    now = clock,
    key = randomUUID(),
    bytes = photo,
    captureLocation: AttendanceLocation = location,
  ) => service.checkIn(employeeId, key, bytes, now, captureLocation);

  const checkOut = (
    now = todayEvening,
    key = randomUUID(),
    bytes = photo,
    captureLocation: AttendanceLocation = location,
  ) => service.checkOut(employeeId, key, bytes, now, captureLocation);

  const rows = () => prisma.attendance.findMany({ where: { employeeId } });
  async function expectFilesMatchEvidence() {
    const evidence = await prisma.attendanceEvidence.findMany();
    expect((await files()).sort()).toEqual(
      evidence.map((row) => `${row.storageKey}.jpg`).sort(),
    );
  }
  async function onlyRow() {
    const [row, ...rest] = await rows();
    expect(rest).toHaveLength(0);
    if (!row) throw new Error('Expected one attendance row');
    return row;
  }

  const location = parseLocation(
    '{"latitude":-6.2550114,"longitude":106.7990874,"accuracyM":12.345,"altitudeM":55.126,"deviceCapturedAt":"2026-12-17T11:02:40Z"}',
  );
  // Every submission now carries location, so the fingerprint always uses the v1 framing.
  const requestHash = (type: 'CHECK_IN' | 'CHECK_OUT') =>
    createHash('sha256')
      .update(`location:v1:${JSON.stringify(location)}\0${type}:`)
      .update(photo)
      .digest('hex');
  const otherLocation = {
    ...location,
    latitude: -6.3,
    altitudeM: null,
    deviceCapturedAt: null,
  };

  it('V13 expires photos and location while preserving attendance, replay and expired evidence reporting', async () => {
    const key = randomUUID();
    const receipt = await checkIn(todayMorning, key);
    await checkOut();
    const attendance = await onlyRow();
    const original = await prisma.attendanceEvidence.findUniqueOrThrow({
      where: { idempotencyKey: key },
    });
    const expiredAt = new Date(todayMorning.getTime() - 91 * 86_400_000);
    await prisma.attendanceEvidence.update({
      where: { id: original.id },
      data: { createdAt: expiredAt },
    });
    // Simulate an interruption after object deletion but before the row was marked.
    await photos.remove(original.storageKey);
    const retention = new PhotoRetentionService(
      prisma,
      photos,
      () => clock,
      90,
      { warn: jest.fn(), error: jest.fn() } as unknown as PinoLogger,
    );
    await retention.run();
    const expired = await prisma.attendanceEvidence.findUniqueOrThrow({
      where: { id: original.id },
    });
    expect(expired).toMatchObject({
      deletedAt: clock,
      latitude: null,
      longitude: null,
      accuracyM: null,
      altitudeM: null,
      deviceCapturedAt: null,
      fileHash: null,
      requestHash: original.requestHash,
      idempotencyKey: key,
      storageKey: original.storageKey,
    });
    await retention.run();
    expect(
      await prisma.attendanceEvidence.findUniqueOrThrow({
        where: { id: original.id },
      }),
    ).toEqual(expired);
    expect(await onlyRow()).toEqual(attendance);
    expect(await checkIn(todayEvening, key)).toEqual(receipt);
    expect(await prisma.attendanceEvidence.count()).toBe(2);
    expect(await files()).toHaveLength(1);
    await expect(photos.read(original.storageKey)).rejects.toMatchObject({
      code: 'ENOENT',
    });
    const records = new RecordsService(prisma, () => clock);
    const history = new HistoryService(prisma, () => clock);
    for (const row of [
      (await records.list({}, {})).data[0],
      (await history.history(employeeId, {})).data[0],
      (await service.todayBatch([employeeId])).rows[0],
    ])
      expect(row).toMatchObject({
        evidence: ['CHECK_OUT'],
        expiredEvidence: ['CHECK_IN'],
      });
    expect(
      await records.detail(attendance.id, employeeId, 'EMPLOYEE'),
    ).toMatchObject({
      evidence: ['CHECK_OUT'],
      expiredEvidence: ['CHECK_IN'],
      checkInLocation: null,
      checkOutLocation: location,
    });
    const recent = await prisma.attendanceEvidence.findFirstOrThrow({
      where: { type: 'CHECK_OUT' },
    });
    expect(recent.deletedAt).toBeNull();
    expect(recent.fileHash).not.toBeNull();
    await expect(photos.read(recent.storageKey)).resolves.toBeInstanceOf(
      Buffer,
    );
    await expect(
      service.evidence(attendance.id, 'CHECK_IN', employeeId, 'EMPLOYEE'),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('stores separate locations atomically and returns them only in authorized detail, hiding legacy and expired metadata', async () => {
    const records = new RecordsService(prisma, () => clock);
    const { attendanceId } = await checkIn(
      todayMorning,
      randomUUID(),
      photo,
      location,
    );
    await checkOut(todayEvening, randomUUID(), photo, otherLocation);
    const detail = await records.detail(attendanceId, employeeId, 'EMPLOYEE');
    expect(detail).toMatchObject({
      checkInLocation: location,
      checkOutLocation: otherLocation,
      checkInAt: todayMorning,
      checkOutAt: todayEvening,
    });
    expect(
      await records.detail(attendanceId, randomUUID(), 'HR_ADMIN'),
    ).toEqual(detail);
    await expect(
      records.detail(attendanceId, randomUUID(), 'EMPLOYEE'),
    ).rejects.toMatchObject({ status: 404 });
    const evidence = await prisma.attendanceEvidence.findMany({
      where: { attendanceId },
    });
    expect(evidence[0]!.fileHash).toBe(evidence[1]!.fileHash);
    for (const item of evidence) {
      expect(item.fileHash).toBe(
        createHash('sha256')
          .update(await readFile(join(photoDir, `${item.storageKey}.jpg`)))
          .digest('hex'),
      );
    }
    expect((await records.list({}, {})).data[0]).not.toHaveProperty(
      'checkInLocation',
    );
    expect((await service.todayBatch([employeeId])).rows[0]).not.toHaveProperty(
      'checkInLocation',
    );
    expect(await service.today(employeeId)).not.toHaveProperty(
      'checkInLocation',
    );
    await prisma.attendanceEvidence.updateMany({
      where: { attendanceId, type: 'CHECK_IN' },
      data: { deletedAt: todayEvening },
    });
    expect(
      await records.detail(attendanceId, employeeId, 'EMPLOYEE'),
    ).toMatchObject({ checkInLocation: null, checkOutLocation: otherLocation });
    const legacy = await checkIn(yesterdayMorning);
    await prisma.attendanceEvidence.updateMany({
      where: { attendanceId: legacy.attendanceId },
      data: {
        latitude: null,
        longitude: null,
        accuracyM: null,
        altitudeM: null,
        deviceCapturedAt: null,
      },
    });
    expect(
      await records.detail(legacy.attendanceId, employeeId, 'EMPLOYEE'),
    ).toMatchObject({ checkInLocation: null, checkOutLocation: null });
    await expectFilesMatchEvidence();
  });

  it.each(['CHECK_IN', 'CHECK_OUT'] as const)(
    'replays canonical %s locations concurrently, after midnight and after a lost response',
    async (type) => {
      if (type === 'CHECK_OUT') await checkIn();
      const submit = type === 'CHECK_IN' ? checkIn : checkOut;
      const now = type === 'CHECK_IN' ? todayMorning : todayEvening;
      const key = randomUUID();
      // The controller parses the header, so a reordered body reaches the service canonical.
      const reordered = parseLocation(
        JSON.stringify({
          deviceCapturedAt: location.deviceCapturedAt,
          altitudeM: location.altitudeM,
          accuracyM: location.accuracyM,
          longitude: location.longitude,
          latitude: location.latitude,
        }),
      );
      const transaction = prisma.$transaction.bind(prisma);
      jest
        .spyOn(prisma, '$transaction')
        .mockImplementationOnce(
          async (run: (tx: Prisma.TransactionClient) => Promise<unknown>) => {
            await transaction(run);
            throw new Error('commit response lost');
          },
        );
      const first = await submit(now, key, photo, location);
      expect(
        await submit(new Date('2026-12-18T17:30:00Z'), key, photo, reordered),
      ).toEqual(first);
      for (const result of await Promise.all(
        Array.from({ length: 5 }, () => submit(now, key, photo, reordered)),
      ))
        expect(result).toEqual(first);
      expect(
        await prisma.attendanceEvidence.count({
          where: { idempotencyKey: key },
        }),
      ).toBe(1);
      await expectFilesMatchEvidence();
    },
  );

  it.each(['CHECK_IN', 'CHECK_OUT'] as const)(
    'races new identical %s locations to one evidence and photo',
    async (type) => {
      if (type === 'CHECK_OUT') await checkIn();
      const submit = type === 'CHECK_IN' ? checkIn : checkOut;
      const key = randomUUID();
      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          submit(todayEvening, key, photo, location),
        ),
      );
      for (const result of results) expect(result).toEqual(results[0]);
      expect(
        await prisma.attendanceEvidence.count({
          where: { idempotencyKey: key },
        }),
      ).toBe(1);
      await expectFilesMatchEvidence();
    },
  );

  it.each(['CHECK_IN', 'CHECK_OUT'] as const)(
    'rejects changed %s locations in normal replay and a missed initial lookup',
    async (type) => {
      if (type === 'CHECK_OUT') await checkIn();
      const submit = type === 'CHECK_IN' ? checkIn : checkOut;
      const key = randomUUID();
      await submit(todayEvening, key, photo, location);
      expect(
        await conflictCode(submit(todayEvening, key, photo, otherLocation)),
      ).toBe('IDEMPOTENCY_CONFLICT');
      jest
        .spyOn(prisma.attendanceEvidence, 'findUnique')
        .mockResolvedValueOnce(null);
      expect(
        await conflictCode(submit(todayEvening, key, photo, otherLocation)),
      ).toBe('IDEMPOTENCY_CONFLICT');
      await expectFilesMatchEvidence();
    },
  );

  it.each(['CHECK_IN', 'CHECK_OUT'] as const)(
    'rejects a different %s location won during commit reconciliation and cleans the losing file',
    async (type) => {
      if (type === 'CHECK_OUT') await checkIn();
      const submit = type === 'CHECK_IN' ? checkIn : checkOut;
      const key = randomUUID();
      jest.spyOn(prisma, '$transaction').mockImplementationOnce(async () => {
        await submit(todayEvening, key, photo, otherLocation);
        throw new Error('lost competing commit');
      });
      expect(
        await conflictCode(submit(todayEvening, key, photo, location)),
      ).toBe('IDEMPOTENCY_CONFLICT');
      await expectFilesMatchEvidence();
      const stored = await prisma.attendanceEvidence.findUniqueOrThrow({
        where: { idempotencyKey: key },
      });
      expect(stored.latitude?.toNumber()).toBe(otherLocation.latitude);
    },
  );

  it.each(['CHECK_IN', 'CHECK_OUT'] as const)(
    'races different %s locations with the same key and accepts exactly one',
    async (type) => {
      if (type === 'CHECK_OUT') await checkIn();
      const submit = type === 'CHECK_IN' ? checkIn : checkOut;
      const key = randomUUID();
      const results = await Promise.allSettled([
        submit(todayEvening, key, photo, location),
        submit(todayEvening, key, photo, otherLocation),
      ]);
      expect(
        results.filter((item) => item.status === 'fulfilled'),
      ).toHaveLength(1);
      const rejected = results.find((item) => item.status === 'rejected');
      expect(rejected?.reason as unknown).toMatchObject({
        status: 409,
        response: { code: 'IDEMPOTENCY_CONFLICT' },
      });
      await expectFilesMatchEvidence();
    },
  );

  it('separates location metadata from original JPEG bytes in replay matching', async () => {
    const key = randomUUID();
    await checkIn(todayMorning, key, photo, location);
    const changedBytes = Buffer.concat([
      photo,
      Buffer.from(`\0location:v1:${JSON.stringify(location)}`),
    ]);
    expect(await conflictCode(checkIn(todayEvening, key, changedBytes))).toBe(
      'IDEMPOTENCY_CONFLICT',
    );
  });

  it('enforces location completeness and all ranges at the database boundary', async () => {
    const { attendanceId } = await checkIn();
    await prisma.attendanceEvidence.updateMany({
      where: { attendanceId },
      data: {
        latitude: null,
        longitude: null,
        accuracyM: null,
        altitudeM: null,
        deviceCapturedAt: null,
      },
    });
    for (const data of [
      { latitude: 1 },
      { longitude: 1 },
      { accuracyM: 1 },
      { altitudeM: 1 },
      { deviceCapturedAt: todayMorning },
      { latitude: 91, longitude: 0, accuracyM: 0 },
      { latitude: -91, longitude: 0, accuracyM: 0 },
      { latitude: 0, longitude: 181, accuracyM: 0 },
      { latitude: 0, longitude: -181, accuracyM: 0 },
      { latitude: 0, longitude: 0, accuracyM: -1 },
      { latitude: 0, longitude: 0, accuracyM: 1000001 },
      { latitude: 0, longitude: 0, accuracyM: 0, altitudeM: -12001 },
      { latitude: 0, longitude: 0, accuracyM: 0, altitudeM: 100001 },
    ])
      await expect(
        prisma.attendanceEvidence.updateMany({ where: { attendanceId }, data }),
      ).rejects.toThrow(
        /evidence_(location_complete|latitude_range|longitude_range|accuracy_range|altitude_range)/,
      );
    expect(
      (await prisma.attendanceEvidence.findFirstOrThrow()).latitude,
    ).toBeNull();
  });

  it('rejects a second check-in and keeps one row', async () => {
    await checkIn(todayMorning);
    expect(await conflictCode(checkIn(todayEvening))).toBe(
      'ALREADY_CHECKED_IN',
    );
    expect((await onlyRow()).checkInAt).toEqual(todayMorning);
    expect(await files()).toHaveLength(1);
  });

  it('rejects checkout before check-in', async () => {
    expect(await conflictCode(checkOut(todayEvening))).toBe('NOT_CHECKED_IN');
    expect(await rows()).toHaveLength(0);
    expect(await files()).toHaveLength(0);
  });

  it('rejects a second checkout and keeps the first time', async () => {
    await checkIn(todayMorning);
    const result = await checkOut(todayEvening);
    expect(result).toEqual({
      attendanceId: (await onlyRow()).id,
      type: 'CHECK_OUT',
      occurredAt: todayEvening,
    });
    const evidence = await prisma.attendanceEvidence.findFirstOrThrow({
      where: { type: 'CHECK_OUT' },
    });
    expect(await files()).toContain(`${evidence.storageKey}.jpg`);
    expect(evidence.requestHash).toBe(requestHash('CHECK_OUT'));
    expect(
      await conflictCode(checkOut(new Date('2026-12-18T11:00:00.000Z'))),
    ).toBe('ALREADY_CHECKED_OUT');
    expect((await onlyRow()).checkOutAt).toEqual(todayEvening);
    expect(await files()).toHaveLength(2);
    expect(await service.today(employeeId, todayEvening)).toEqual({
      workDate: '2026-12-18',
      status: 'SELESAI',
      checkInAt: todayMorning,
      checkOutAt: todayEvening,
      durationSeconds: 9 * 3600,
    });
  });

  it('accepts exactly one of ten concurrent check-ins', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => checkIn()),
    );
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(rejected).toHaveLength(9);
    for (const r of rejected) {
      expect(r.reason).toBeInstanceOf(ConflictException);
      expect(
        ((r.reason as ConflictException).getResponse() as { code: string })
          .code,
      ).toBe('ALREADY_CHECKED_IN');
    }
    expect(await rows()).toHaveLength(1);
    expect(await files()).toHaveLength(1);
    await expectFilesMatchEvidence();
  });

  it('accepts exactly one of ten concurrent checkouts', async () => {
    await checkIn(todayMorning);
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => checkOut()),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const winner = results.find((r) => r.status === 'fulfilled');
    const rejected = results.find((r) => r.status === 'rejected');
    expect(
      (
        (rejected?.reason as ConflictException).getResponse() as {
          code: string;
        }
      ).code,
    ).toBe('ALREADY_CHECKED_OUT');
    expect((await onlyRow()).checkOutAt).toEqual(winner?.value.occurredAt);
    expect(
      await prisma.attendanceEvidence.count({ where: { type: 'CHECK_OUT' } }),
    ).toBe(1);
    expect(await files()).toHaveLength(2);
    await expectFilesMatchEvidence();
  });

  it('replays checkout, including after midnight, without another evidence or file', async () => {
    await checkIn();
    const key = randomUUID();
    const first = await checkOut(todayEvening, key);
    expect(await checkOut(todayEvening, key)).toEqual(first);
    expect(await checkOut(new Date('2026-12-18T17:30:00Z'), key)).toEqual(
      first,
    );
    expect(
      await prisma.attendanceEvidence.count({ where: { type: 'CHECK_OUT' } }),
    ).toBe(1);
    expect(await files()).toHaveLength(2);
  });

  it('replays five concurrent identical checkouts to one evidence and file', async () => {
    await checkIn();
    const key = randomUUID();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => checkOut(todayEvening, key)),
    );
    for (const result of results) expect(result).toEqual(results[0]);
    expect(
      await prisma.attendanceEvidence.count({ where: { type: 'CHECK_OUT' } }),
    ).toBe(1);
    expect(await files()).toHaveLength(2);
    await expectFilesMatchEvidence();
  });

  it('replays checkout when the first key lookup misses a just-committed submission', async () => {
    await checkIn();
    const key = randomUUID();
    const first = await checkOut(todayEvening, key);
    jest
      .spyOn(prisma.attendanceEvidence, 'findUnique')
      .mockResolvedValueOnce(null);
    expect(await checkOut(todayEvening, key)).toEqual(first);
    await expectFilesMatchEvidence();
  });

  it('rejects a checkout key reused for another operation or changed bytes', async () => {
    const key = randomUUID();
    await checkIn(todayMorning, key);
    expect(await conflictCode(checkOut(todayEvening, key))).toBe(
      'IDEMPOTENCY_CONFLICT',
    );
    const outKey = randomUUID();
    await checkOut(todayEvening, outKey);
    expect(
      await conflictCode(
        checkOut(
          todayEvening,
          outKey,
          Buffer.concat([photo, Buffer.from([0])]),
        ),
      ),
    ).toBe('IDEMPOTENCY_CONFLICT');
    expect(await files()).toHaveLength(2);
  });

  it('lets an open yesterday stay open while today starts a new session', async () => {
    await checkIn(yesterdayMorning);
    await checkIn(todayMorning);
    const all = await prisma.attendance.findMany({
      where: { employeeId },
      orderBy: { workDate: 'asc' },
    });
    expect(all.map((r) => r.workDate.toISOString().slice(0, 10))).toEqual([
      '2026-12-17',
      '2026-12-18',
    ]);
    expect(all[0]?.checkOutAt).toBeNull();
    expect((await service.today(employeeId)).status).toBe('SEDANG_BEKERJA');
  });

  it('does not check out yesterday across WIB midnight', async () => {
    await checkIn(yesterdayMorning);
    expect(await service.today(employeeId)).toEqual({
      workDate: '2026-12-18',
      status: 'BELUM_ABSEN',
      checkInAt: null,
      checkOutAt: null,
      durationSeconds: null,
    });
    // 00:30 WIB on the next business date.
    const afterMidnight = new Date('2026-12-17T17:30:00.000Z');
    expect(await conflictCode(checkOut(afterMidnight))).toBe('NOT_CHECKED_IN');
    const yesterday = await onlyRow();
    expect(yesterday.checkInAt).toEqual(yesterdayMorning);
    expect(yesterday.checkOutAt).toBeNull();
    expect(await files()).toHaveLength(1);
  });

  it('rejects checkout before check-in at the database level', async () => {
    const { attendanceId } = await checkIn(todayMorning);
    await expect(
      prisma.attendance.update({
        where: { id: attendanceId },
        data: { checkOutAt: yesterdayEvening },
      }),
    ).rejects.toThrow(/attendances_check_out_after_check_in/);
    expect((await onlyRow()).checkOutAt).toBeNull();
  });

  it('stores one private normalized file with its attendance and evidence rows', async () => {
    const key = randomUUID();
    const result = await checkIn(todayMorning, key);
    const row = await onlyRow();
    expect(result).toEqual({
      attendanceId: row.id,
      type: 'CHECK_IN',
      occurredAt: todayMorning,
    });
    const evidence = await prisma.attendanceEvidence.findMany({
      where: { attendanceId: row.id },
    });
    expect(evidence).toHaveLength(1);
    const [stored] = evidence;
    expect(await files()).toEqual([`${stored!.storageKey}.jpg`]);
    const path = join(photoDir, `${stored!.storageKey}.jpg`);
    const bytes = await readFile(path);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(stored).toMatchObject({
      type: 'CHECK_IN',
      idempotencyKey: key,
      fileSize: bytes.length,
      fileHash: createHash('sha256').update(bytes).digest('hex'),
      requestHash: requestHash('CHECK_IN'),
    });
  });

  it('replays an identical submission, even after WIB midnight, without a new row or file', async () => {
    const key = randomUUID();
    const first = await checkIn(todayMorning, key);
    expect(await checkIn(todayEvening, key)).toEqual(first);
    // 00:30 WIB on the next business date.
    expect(await checkIn(new Date('2026-12-18T17:30:00.000Z'), key)).toEqual(
      first,
    );
    expect(await rows()).toHaveLength(1);
    expect(await files()).toHaveLength(1);
  });

  it('replays concurrent identical submissions to one row and one file', async () => {
    const key = randomUUID();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => checkIn(todayMorning, key)),
    );
    for (const result of results) expect(result).toEqual(results[0]);
    expect(await rows()).toHaveLength(1);
    expect(await files()).toHaveLength(1);
  });

  it('replays a retry whose key lookup ran just before the first request committed', async () => {
    const key = randomUUID();
    const first = await checkIn(todayMorning, key);
    // The retry's first key lookup saw nothing; the row committed before its eligibility check.
    jest
      .spyOn(prisma.attendanceEvidence, 'findUnique')
      .mockResolvedValueOnce(null);
    expect(await checkIn(todayMorning, key)).toEqual(first);
    expect(await files()).toHaveLength(1);
  });

  it('rejects a reused key with other bytes or another actor without revealing it', async () => {
    const key = randomUUID();
    await checkIn(todayMorning, key);
    const other = await sharp(photo).rotate(90).jpeg().toBuffer();
    expect(await conflictCode(checkIn(todayMorning, key, other))).toBe(
      'IDEMPOTENCY_CONFLICT',
    );
    expect(
      await conflictCode(
        service.checkIn(randomUUID(), key, photo, todayMorning, location),
      ),
    ).toBe('IDEMPOTENCY_CONFLICT');
    expect(await files()).toHaveLength(1);
    expect(await prisma.attendance.count()).toBe(1);
  });

  it.each(['CHECK_IN', 'CHECK_OUT'] as const)(
    'keeps the referenced photo after a lost %s commit response',
    async (type) => {
      if (type === 'CHECK_OUT') await checkIn();
      const transaction = prisma.$transaction.bind(prisma);
      jest
        .spyOn(prisma, '$transaction')
        .mockImplementationOnce(
          async (run: (tx: Prisma.TransactionClient) => Promise<unknown>) => {
            await transaction(run);
            throw new Error('commit response lost');
          },
        );
      const key = randomUUID();
      const result = await (type === 'CHECK_IN'
        ? checkIn(todayMorning, key)
        : checkOut(todayEvening, key));
      expect(result).toEqual({
        attendanceId: (await onlyRow()).id,
        type,
        occurredAt: type === 'CHECK_IN' ? todayMorning : todayEvening,
      });
      const evidence = await prisma.attendanceEvidence.findUniqueOrThrow({
        where: { idempotencyKey: key },
      });
      expect(await files()).toContain(`${evidence.storageKey}.jpg`);
      expect(
        await readFile(join(photoDir, `${evidence.storageKey}.jpg`)),
      ).toBeTruthy();
      expect(await files()).toHaveLength(type === 'CHECK_IN' ? 1 : 2);
    },
  );

  it('replays the winner when a same-key request loses with a non-conflict error', async () => {
    const key = randomUUID();
    let winner: unknown;
    jest.spyOn(prisma, '$transaction').mockImplementationOnce(async () => {
      // The same submission commits elsewhere while this transaction dies (e.g. deadlock).
      winner = await checkIn(todayMorning, key);
      throw new Error('deadlock');
    });
    expect(await checkIn(todayMorning, key)).toEqual(winner);
    expect(await files()).toHaveLength(1);
    expect(await rows()).toHaveLength(1);
  });

  it.each(['CHECK_IN', 'CHECK_OUT'] as const)(
    'keeps the file if %s commit reconciliation itself fails',
    async (type) => {
      if (type === 'CHECK_OUT') await checkIn();
      const before = (await files()).length;
      const failure = new Error('uncertain commit');
      jest.spyOn(prisma, '$transaction').mockRejectedValueOnce(failure);
      jest
        .spyOn(prisma.attendanceEvidence, 'findUnique')
        .mockResolvedValueOnce(null)
        .mockRejectedValueOnce(new Error('database unavailable'));
      const log = jest
        .spyOn(service['logger'], 'error')
        .mockImplementation(() => undefined);
      await expect(type === 'CHECK_IN' ? checkIn() : checkOut()).rejects.toBe(
        failure,
      );
      expect(await files()).toHaveLength(before + 1);
      expect(log).toHaveBeenCalledWith(
        { storageKey: expect.any(String) as string },
        'Photo commit reconciliation failed',
      );
    },
  );

  it.each(['CHECK_IN', 'CHECK_OUT'] as const)(
    'does not write to the database if %s photo storage fails',
    async (type) => {
      if (type === 'CHECK_OUT') await checkIn();
      const transaction = jest.spyOn(prisma, '$transaction');
      jest
        .spyOn(photos, 'put')
        .mockRejectedValueOnce(new Error('storage unavailable'));
      await expect(
        type === 'CHECK_IN' ? checkIn() : checkOut(),
      ).rejects.toThrow('storage unavailable');
      expect(transaction).not.toHaveBeenCalled();
      expect(await prisma.attendanceEvidence.count()).toBe(
        type === 'CHECK_IN' ? 0 : 1,
      );
      expect(await files()).toHaveLength(type === 'CHECK_IN' ? 0 : 1);
      if (type === 'CHECK_OUT') expect((await onlyRow()).checkOutAt).toBeNull();
      else expect(await rows()).toHaveLength(0);
    },
  );

  it.each(['CHECK_IN', 'CHECK_OUT'] as const)(
    'rolls back %s and removes its file on a pre-commit failure',
    async (type) => {
      if (type === 'CHECK_OUT') await checkIn();
      const transaction = prisma.$transaction.bind(prisma);
      const spy = jest
        .spyOn(prisma, '$transaction')
        .mockImplementationOnce(
          (run: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
            transaction((tx) =>
              run(
                new Proxy(tx, {
                  get: (target, property) =>
                    property === 'attendanceEvidence'
                      ? {
                          create: () =>
                            Promise.reject(
                              new Error('forced evidence failure'),
                            ),
                        }
                      : (Reflect.get(target, property) as unknown),
                }),
              ),
            ),
        );
      await expect(
        type === 'CHECK_IN'
          ? checkIn(todayMorning, randomUUID(), photo, location)
          : checkOut(todayEvening, randomUUID(), photo, location),
      ).rejects.toThrow('forced evidence failure');
      spy.mockRestore();
      expect(await rows()).toHaveLength(type === 'CHECK_IN' ? 0 : 1);
      expect(await files()).toHaveLength(type === 'CHECK_IN' ? 0 : 1);
      expect(await prisma.attendanceEvidence.count()).toBe(
        type === 'CHECK_IN' ? 0 : 1,
      );
      if (type === 'CHECK_OUT') expect((await onlyRow()).checkOutAt).toBeNull();
    },
  );
  it('batches only requested employees for today and lists available evidence types', async () => {
    await checkIn(yesterdayMorning);
    const current = await checkIn();
    const otherId = randomUUID();
    await service.checkIn(otherId, randomUUID(), photo, undefined, location);
    const batch = await service.todayBatch([employeeId, randomUUID()]);
    expect(batch).toEqual({
      workDate: '2026-12-18',
      rows: [
        {
          employeeId,
          attendanceId: current.attendanceId,
          status: 'SEDANG_BEKERJA',
          checkInAt: todayMorning,
          checkOutAt: null,
          durationSeconds: null,
          evidence: ['CHECK_IN'],
          expiredEvidence: [],
        },
      ],
    });
    expect(await service.todayBatch([])).toEqual({
      workDate: '2026-12-18',
      rows: [],
    });
    await prisma.attendanceEvidence.updateMany({
      where: { attendanceId: current.attendanceId },
      data: { deletedAt: todayMorning },
    });
    expect((await service.todayBatch([employeeId])).rows[0]).toMatchObject({
      evidence: [],
      expiredEvidence: ['CHECK_IN'],
    });
  });

  it('serves photo bytes to owner or HR and hides other owners, missing and deleted evidence', async () => {
    const row = await checkIn();
    const evidence = await prisma.attendanceEvidence.findFirstOrThrow({
      where: { attendanceId: row.attendanceId },
    });
    const stored = await readFile(join(photoDir, `${evidence.storageKey}.jpg`));
    expect(
      await service.evidence(
        row.attendanceId,
        'CHECK_IN',
        employeeId,
        'EMPLOYEE',
      ),
    ).toEqual(stored);
    expect(
      await service.evidence(
        row.attendanceId,
        'CHECK_IN',
        randomUUID(),
        'HR_ADMIN',
      ),
    ).toEqual(stored);
    const notFound = { response: { code: 'NOT_FOUND' }, status: 404 };
    await expect(
      service.evidence(row.attendanceId, 'CHECK_IN', randomUUID(), 'EMPLOYEE'),
    ).rejects.toMatchObject(notFound);
    await expect(
      service.evidence(
        row.attendanceId,
        'CHECK_IN',
        employeeId,
        'INVALID_ROLE',
      ),
    ).rejects.toMatchObject(notFound);
    await expect(
      service.evidence(row.attendanceId, 'CHECK_IN', '', 'HR_ADMIN'),
    ).rejects.toMatchObject(notFound);
    await expect(
      service.evidence(randomUUID(), 'CHECK_IN', employeeId, 'EMPLOYEE'),
    ).rejects.toMatchObject(notFound);
    await expect(
      service.evidence(row.attendanceId, 'CHECK_OUT', employeeId, 'EMPLOYEE'),
    ).rejects.toMatchObject(notFound);
    await prisma.attendanceEvidence.update({
      where: { id: evidence.id },
      data: { deletedAt: todayMorning },
    });
    await expect(
      service.evidence(row.attendanceId, 'CHECK_IN', employeeId, 'EMPLOYEE'),
    ).rejects.toMatchObject(notFound);
    await expect(
      service.evidence(row.attendanceId, 'CHECK_IN', randomUUID(), 'HR_ADMIN'),
    ).rejects.toMatchObject(notFound);
    await prisma.attendanceEvidence.update({
      where: { id: evidence.id },
      data: { deletedAt: null },
    });
    await rm(join(photoDir, `${evidence.storageKey}.jpg`));
    await expect(
      service.evidence(row.attendanceId, 'CHECK_IN', employeeId, 'EMPLOYEE'),
    ).rejects.toMatchObject(notFound);
  });
});
