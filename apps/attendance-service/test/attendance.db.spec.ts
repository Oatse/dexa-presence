import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { AttendanceService } from '../src/modules/attendance/attendance.service';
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

  beforeAll(async () => {
    if (!url?.includes('attendance_shadow'))
      throw new Error(
        'ATTENDANCE_TEST_DATABASE_URL must target attendance_shadow',
      );
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    service = new AttendanceService(prisma, () => todayMorning);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });
  beforeEach(async () => {
    await prisma.$executeRawUnsafe('DELETE FROM attendance_evidences');
    await prisma.$executeRawUnsafe('DELETE FROM attendances');
    employeeId = randomUUID();
  });

  const rows = () => prisma.attendance.findMany({ where: { employeeId } });
  async function onlyRow() {
    const [row, ...rest] = await rows();
    expect(rest).toHaveLength(0);
    if (!row) throw new Error('Expected one attendance row');
    return row;
  }

  it('rejects a second check-in and keeps one row', async () => {
    await service.checkIn(employeeId, todayMorning);
    expect(await conflictCode(service.checkIn(employeeId, todayEvening))).toBe(
      'ALREADY_CHECKED_IN',
    );
    expect((await onlyRow()).checkInAt).toEqual(todayMorning);
  });

  it('rejects checkout before check-in', async () => {
    expect(await conflictCode(service.checkOut(employeeId, todayEvening))).toBe(
      'NOT_CHECKED_IN',
    );
    expect(await rows()).toHaveLength(0);
  });

  it('rejects a second checkout and keeps the first time', async () => {
    await service.checkIn(employeeId, todayMorning);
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
      Array.from({ length: 10 }, () => service.checkIn(employeeId)),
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
  });

  it('accepts exactly one of two concurrent checkouts', async () => {
    await service.checkIn(employeeId, todayMorning);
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
    await service.checkIn(employeeId, yesterdayMorning);
    await service.checkIn(employeeId, todayMorning);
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
    await service.checkIn(employeeId, yesterdayMorning);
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
    const row = await service.checkIn(employeeId, todayMorning);
    await expect(
      prisma.attendance.update({
        where: { id: row.id },
        data: { checkOutAt: yesterdayEvening },
      }),
    ).rejects.toThrow(/attendances_check_out_after_check_in/);
    expect((await onlyRow()).checkOutAt).toBeNull();
  });
});
