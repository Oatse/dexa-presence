import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConflictException } from '@nestjs/common';
import sharp from 'sharp';
import type { Prisma } from '../src/generated/prisma/client';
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
    service = new AttendanceService(prisma, new LocalPhotoStore(), () => clock);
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
    await prisma.$executeRawUnsafe('DELETE FROM attendance_evidences');
    await prisma.$executeRawUnsafe('DELETE FROM attendances');
    for (const file of await readdir(photoDir)) await rm(join(photoDir, file));
    employeeId = randomUUID();
    clock = todayMorning;
  });

  const files = () => readdir(photoDir);
  const checkIn = (now = clock, key = randomUUID(), bytes = photo) =>
    service.checkIn(employeeId, key, bytes, now);

  const rows = () => prisma.attendance.findMany({ where: { employeeId } });
  async function onlyRow() {
    const [row, ...rest] = await rows();
    expect(rest).toHaveLength(0);
    if (!row) throw new Error('Expected one attendance row');
    return row;
  }

  it('rejects a second check-in and keeps one row', async () => {
    await checkIn(todayMorning);
    expect(await conflictCode(checkIn(todayEvening))).toBe(
      'ALREADY_CHECKED_IN',
    );
    expect((await onlyRow()).checkInAt).toEqual(todayMorning);
    expect(await files()).toHaveLength(1);
  });

  it('rejects checkout before check-in', async () => {
    expect(await conflictCode(service.checkOut(employeeId, todayEvening))).toBe(
      'NOT_CHECKED_IN',
    );
    expect(await rows()).toHaveLength(0);
  });

  it('rejects a second checkout and keeps the first time', async () => {
    await checkIn(todayMorning);
    await service.checkOut(employeeId, todayEvening);
    expect(
      await conflictCode(
        service.checkOut(employeeId, new Date('2026-12-18T11:00:00.000Z')),
      ),
    ).toBe('ALREADY_CHECKED_OUT');
    expect((await onlyRow()).checkOutAt).toEqual(todayEvening);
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
  });

  it('accepts exactly one of two concurrent checkouts', async () => {
    await checkIn(todayMorning);
    const results = await Promise.allSettled([
      service.checkOut(employeeId, todayEvening),
      service.checkOut(employeeId, new Date('2026-12-18T10:00:00.001Z')),
    ]);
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
    expect((await onlyRow()).checkOutAt).toEqual(winner?.value.checkOutAt);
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
    expect(
      await conflictCode(service.checkOut(employeeId, afterMidnight)),
    ).toBe('NOT_CHECKED_IN');
    const yesterday = await onlyRow();
    expect(yesterday.checkInAt).toEqual(yesterdayMorning);
    expect(yesterday.checkOutAt).toBeNull();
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
      requestHash: createHash('sha256')
        .update('CHECK_IN:')
        .update(photo)
        .digest('hex'),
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
        service.checkIn(randomUUID(), key, photo, todayMorning),
      ),
    ).toBe('IDEMPOTENCY_CONFLICT');
    expect(await files()).toHaveLength(1);
    expect(await prisma.attendance.count()).toBe(1);
  });

  it('leaves no row and no file when the transaction fails after the file write', async () => {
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
                          Promise.reject(new Error('forced evidence failure')),
                      }
                    : (Reflect.get(target, property) as unknown),
              }),
            ),
          ),
      );
    await expect(checkIn()).rejects.toThrow('forced evidence failure');
    spy.mockRestore();
    expect(await rows()).toHaveLength(0);
    expect(await files()).toHaveLength(0);
  });
  it('batches only requested employees for today and lists available evidence types', async () => {
    await checkIn(yesterdayMorning);
    const current = await checkIn();
    const otherId = randomUUID();
    await service.checkIn(otherId, randomUUID(), photo);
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
    expect((await service.todayBatch([employeeId])).rows[0]!.evidence).toEqual(
      [],
    );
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
