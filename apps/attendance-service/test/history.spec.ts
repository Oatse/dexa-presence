import { BadRequestException } from '@nestjs/common';
import { HistoryController } from '../src/modules/attendance/history.controller';
import { HistoryService } from '../src/modules/attendance/history.service';
import { PrismaService } from '../src/prisma.service';

const actor = '00000000-0000-4000-8000-000000000001';
it('uses one read transaction and stable ordering with the actor and inclusive dates', async () => {
  const count = jest.fn().mockReturnValue(Promise.resolve(0));
  const findMany = jest.fn().mockReturnValue(Promise.resolve([]));
  const transaction = jest.fn((queries: Promise<unknown>[]) =>
    Promise.all(queries),
  );
  const prisma = {
    attendance: { count, findMany },
    $transaction: transaction,
  } as unknown as PrismaService;
  const service = new HistoryService(
    prisma,
    () => new Date('2026-12-17T17:30:00Z'),
  );
  expect(await service.history(actor, {})).toEqual({
    data: [],
    meta: { page: 1, limit: 10, total: 0, totalPages: 0 },
    range: { from: '2026-11-19', to: '2026-12-18' },
  });
  expect(transaction).toHaveBeenCalledTimes(1);
  expect(count).toHaveBeenCalledWith({
    where: {
      employeeId: actor,
      workDate: { gte: new Date('2026-11-19'), lte: new Date('2026-12-18') },
    },
  });
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      orderBy: [{ workDate: 'desc' }, { id: 'desc' }],
      skip: 0,
      take: 10,
    }),
  );
  const controller = new HistoryController(service);
  expect(() => controller.history('', {})).toThrow(BadRequestException);
  for (const query of [
    { page: '0' },
    { limit: '101' },
    { from: '2026-02-30' },
    { from: '2026-12-19' },
    { from: '2025-01-01' },
    { to: ['2026-12-18'] },
    { sort: 'unknown' },
    { order: 'asc' },
    { sort: 'checkIn', order: 'bad' },
    { sort: ['workDate', 'checkIn'] },
    { sort: 'checkOut', order: ['asc', 'desc'] },
  ])
    await expect(service.history(actor, query)).rejects.toMatchObject({
      response: { code: 'VALIDATION_FAILED' },
    });
  expect(transaction).toHaveBeenCalledTimes(1);
});

it('sorts nullable checkout last and adds a stable id tie-breaker', async () => {
  const findMany = jest.fn().mockResolvedValue([]);
  const service = new HistoryService(
    {
      attendance: { count: jest.fn().mockResolvedValue(0), findMany },
      $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
    } as unknown as PrismaService,
    () => new Date('2026-12-18T01:00:00Z'),
  );
  await service.history(actor, { sort: 'checkOut' });
  expect(findMany).toHaveBeenLastCalledWith(
    expect.objectContaining({
      orderBy: [{ checkOutAt: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
    }),
  );
});

it('derives past incomplete state, duration and evidence without leaking persistence fields', async () => {
  const past = {
    id: 'past',
    employeeId: actor,
    workDate: new Date('2026-12-17'),
    checkInAt: new Date('2026-12-17T01:00:00Z'),
    checkOutAt: null,
    evidences: [{ type: 'CHECK_IN', deletedAt: new Date('2026-12-18') }],
  };
  const finished = {
    ...past,
    id: 'finished',
    workDate: new Date('2026-12-18'),
    checkInAt: new Date('2026-12-18T01:00:00Z'),
    checkOutAt: new Date('2026-12-18T09:30:00Z'),
    evidences: [
      { type: 'CHECK_IN', deletedAt: null },
      { type: 'CHECK_OUT', deletedAt: null },
    ],
  };
  const prisma = {
    attendance: { count: jest.fn(), findMany: jest.fn() },
    $transaction: jest.fn().mockResolvedValue([2, [finished, past]]),
  } as unknown as PrismaService;
  const service = new HistoryService(
    prisma,
    () => new Date('2026-12-18T01:00:00Z'),
  );
  const result = await service.history(actor, {});
  expect(result.data).toEqual([
    {
      attendanceId: 'finished',
      workDate: '2026-12-18',
      status: 'SELESAI',
      checkInAt: finished.checkInAt,
      checkOutAt: finished.checkOutAt,
      durationSeconds: 30600,
      evidence: ['CHECK_IN', 'CHECK_OUT'],
      expiredEvidence: [],
    },
    {
      attendanceId: 'past',
      workDate: '2026-12-17',
      status: 'BELUM_LENGKAP',
      checkInAt: past.checkInAt,
      checkOutAt: null,
      durationSeconds: null,
      evidence: [],
      expiredEvidence: ['CHECK_IN'],
    },
  ]);
});
