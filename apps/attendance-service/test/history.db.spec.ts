import { RecordsService } from '../src/modules/attendance/records.service';
import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../src/prisma.service';
import { HistoryService } from '../src/modules/attendance/history.service';

const url = process.env.ATTENDANCE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const today = new Date('2026-12-17T17:30:00.000Z');

suite('personal history on MySQL (ATTENDANCE_TEST_DATABASE_URL)', () => {
  let prisma: PrismaService;
  let history: HistoryService;
  let actor: string;
  const insert = (employeeId: string, date: string, finished = false) =>
    prisma.attendance.create({
      data: {
        employeeId,
        workDate: new Date(date),
        checkInAt: new Date(`${date}T01:00:00Z`),
        checkOutAt: finished ? new Date(`${date}T09:30:00Z`) : null,
      },
    });
  beforeAll(async () => {
    if (!url?.includes('attendance_shadow'))
      throw new Error(
        'ATTENDANCE_TEST_DATABASE_URL must target attendance_shadow',
      );
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    history = new HistoryService(prisma, () => today);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });
  beforeEach(async () => {
    await prisma.attendanceEvidence.deleteMany();
    await prisma.attendance.deleteMany();
    actor = randomUUID();
  });

  it('sorts both lists before pagination with id ties and null checkout last in either direction', async () => {
    const records = new RecordsService(prisma, () => today);
    const open = await insert(actor, '2026-12-15');
    const early = await insert(actor, '2026-12-16', true);
    const tie = await insert(actor, '2026-12-17', true);
    const late = await insert(actor, '2026-12-18', true);
    await prisma.attendance.updateMany({
      where: { id: { in: [early.id, tie.id] } },
      data: {
        checkInAt: new Date('2026-12-16T01:00:00Z'),
        checkOutAt: new Date('2026-12-18T08:00:00Z'),
      },
    });
    await insert(randomUUID(), '2026-12-18', true);
    const ties = [early.id, tie.id].sort();
    for (const sort of ['workDate', 'checkIn', 'checkOut']) {
      for (const order of ['asc', 'desc']) {
        const expected =
          sort === 'workDate'
            ? order === 'asc'
              ? [open.id, early.id, tie.id, late.id]
              : [late.id, tie.id, early.id, open.id]
            : order === 'desc'
              ? [late.id, ...ties, open.id]
              : sort === 'checkOut'
                ? [...ties, late.id, open.id]
                : [open.id, ...ties, late.id];
        for (const list of [
          (query: Parameters<HistoryService['history']>[1]) =>
            history.history(actor, query),
          (query: Parameters<HistoryService['history']>[1]) =>
            records.list(query, { employeeIds: [actor] }),
        ]) {
          const result = await list({ sort, order });
          expect(result.data.map((row) => row.attendanceId)).toEqual(expected);
          const pages: string[] = [];
          for (let page = 1; page <= expected.length; page++) {
            const result = await list({
              sort,
              order,
              page: String(page),
              limit: '1',
            });
            pages.push(result.data[0]!.attendanceId);
          }
          expect(pages).toEqual(expected);
        }
      }
    }
  });

  it('filters HR records in SQL before pagination with descending check-in and id tie-breakers', async () => {
    const records = new RecordsService(prisma, () => today);
    const other = randomUUID();
    const past = await insert(actor, '2026-12-17');
    const done = await insert(actor, '2026-12-18', true);
    const open = await insert(other, '2026-12-18');
    const tie = await insert(randomUUID(), '2026-12-18');
    const later = await insert(randomUUID(), '2026-12-18');
    await prisma.attendance.update({
      where: { id: later.id },
      data: { checkInAt: new Date('2026-12-18T02:00:00Z') },
    });
    const expectedIds = [done.id, open.id, tie.id].sort().reverse();
    const all = await records.list({}, {});
    expect(all.data.map((row) => row.attendanceId)).toEqual([
      later.id,
      ...expectedIds,
      past.id,
    ]);
    for (const [status, ids] of [
      ['SELESAI', [done.id]],
      ['BELUM_LENGKAP', [past.id]],
      ['SEDANG_BEKERJA', [later.id, ...[open.id, tie.id].sort().reverse()]],
    ] as const) {
      const result = await records.list({ status, limit: '1' }, {});
      expect(result.meta.total).toBe(ids.length);
      expect(result.data.map((row) => row.attendanceId)).toEqual(
        ids.slice(0, 1),
      );
      if (ids.length > 1) {
        const second = await records.list(
          { status, limit: '1', page: '2' },
          {},
        );
        expect(second.data[0]?.attendanceId).toBe(ids[1]);
      }
    }
    const filtered = await records.list({}, { employeeIds: [actor] });
    expect(filtered.data.map((row) => row.attendanceId)).toEqual([
      done.id,
      past.id,
    ]);
    expect((await records.list({}, { employeeIds: [] })).meta.total).toBe(0);
    expect(
      (await records.detail(done.id, actor, 'EMPLOYEE')).attendanceId,
    ).toBe(done.id);
    await expect(
      records.detail(done.id, other, 'EMPLOYEE'),
    ).rejects.toMatchObject({ status: 404 });
    expect(
      (await records.detail(done.id, other, 'HR_ADMIN')).attendanceId,
    ).toBe(done.id);
    for (const query of [
      { from: '2026-02-30' },
      { from: '2025-01-01' },
      { from: '2026-12-19' },
    ])
      await expect(records.list(query, {})).rejects.toBeInstanceOf(
        BadRequestException,
      );
  });

  it('includes both range boundaries, only own records, statuses, duration and undeleted evidence', async () => {
    const past = await insert(actor, '2026-12-17');
    const current = await insert(actor, '2026-12-18', true);
    await insert(actor, '2026-12-16');
    await insert(randomUUID(), '2026-12-18');
    for (const type of ['CHECK_IN', 'CHECK_OUT'] as const)
      await prisma.attendanceEvidence.create({
        data: {
          attendanceId: current.id,
          type,
          storageKey: randomUUID(),
          fileSize: 10,
          idempotencyKey: randomUUID(),
          requestHash: 'a'.repeat(64),
          deletedAt: type === 'CHECK_OUT' ? today : null,
        },
      });
    const result = await history.history(actor, {
      from: '2026-12-17',
      to: '2026-12-18',
    });
    expect(result.data).toEqual([
      {
        attendanceId: current.id,
        workDate: '2026-12-18',
        status: 'SELESAI',
        checkInAt: current.checkInAt,
        checkOutAt: current.checkOutAt,
        durationSeconds: 30600,
        evidence: ['CHECK_IN'],
        expiredEvidence: ['CHECK_OUT'],
      },
      {
        attendanceId: past.id,
        workDate: '2026-12-17',
        status: 'BELUM_LENGKAP',
        checkInAt: past.checkInAt,
        checkOutAt: null,
        durationSeconds: null,
        evidence: [],
        expiredEvidence: [],
      },
    ]);
    expect(result.meta).toEqual({
      page: 1,
      limit: 10,
      total: 2,
      totalPages: 1,
    });
  });

  it('defaults to the last 30 WIB dates and paginates descending without overlap', async () => {
    await insert(actor, '2026-11-18');
    const first = await insert(actor, '2026-11-19');
    const second = await insert(actor, '2026-12-17');
    const third = await insert(actor, '2026-12-18');
    const defaults = await history.history(actor, {});
    expect(defaults.range).toEqual({ from: '2026-11-19', to: '2026-12-18' });
    expect(defaults.data.map((row) => row.attendanceId)).toEqual([
      third.id,
      second.id,
      first.id,
    ]);
    expect(defaults.data[0]?.status).toBe('SEDANG_BEKERJA');
    const paged = await history.history(actor, { page: '2', limit: '2' });
    expect(paged.data.map((row) => row.attendanceId)).toEqual([first.id]);
    expect(paged.meta).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });
    expect(
      (await history.history(actor, { page: '3', limit: '2' })).data,
    ).toEqual([]);
    expect((await history.history(actor, { to: '2026-12-17' })).range).toEqual({
      from: '2026-11-18',
      to: '2026-12-17',
    });
  });

  it.each([
    { from: '2026-02-30' },
    { to: '2026-13-01' },
    { from: '18-12-2026' },
    { from: '2026-12-19', to: '2026-12-18' },
    { from: '2025-12-17', to: '2026-12-18' },
    { page: '0' },
    { page: '1.5' },
    { page: '9007199254740992' },
    { limit: '101' },
    { limit: '0' },
    { from: ['2026-12-18'] },
  ])('rejects invalid query %j', async (query) => {
    await expect(history.history(actor, query)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(history.history(actor, query)).rejects.toMatchObject({
      response: { code: 'VALIDATION_FAILED' },
    });
  });
  it('accepts 366 inclusive dates', async () => {
    expect(
      (await history.history(actor, { from: '2025-12-18', to: '2026-12-18' }))
        .range.from,
    ).toBe('2025-12-18');
  });
});
