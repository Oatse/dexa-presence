import { BadRequestException } from '@nestjs/common';
import { RecordsService } from '../src/modules/attendance/records.service';
import { PrismaService } from '../src/prisma.service';

const id = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
function setup() {
  const count = jest
    .fn<Promise<number>, [{ where: unknown }]>()
    .mockResolvedValue(0);
  const findMany = jest.fn().mockResolvedValue([]);
  const findFirst = jest.fn().mockResolvedValue(null);
  const service = new RecordsService(
    {
      attendance: { count, findMany, findFirst },
      $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
    } as unknown as PrismaService,
    () => new Date('2026-12-17T17:30:00Z'),
  );
  return { service, count, findMany, findFirst };
}

it.each([
  ['SELESAI', { checkOutAt: { not: null } }],
  ['SEDANG_BEKERJA', { checkOutAt: null, workDate: new Date('2026-12-18') }],
  [
    'BELUM_LENGKAP',
    { checkOutAt: null, workDate: { lt: new Date('2026-12-18') } },
  ],
])(
  'pushes %s and employee ids into both SQL queries before pagination',
  async (status, condition) => {
    const { service, count, findMany } = setup();
    const result = await service.list(
      { status, page: '2', limit: '1' },
      { employeeIds: [id] },
    );
    expect(result.range).toEqual({ from: '2026-11-19', to: '2026-12-18' });
    expect(count).toHaveBeenCalledWith({
      where: {
        AND: [
          {
            workDate: {
              gte: new Date('2026-11-19'),
              lte: new Date('2026-12-18'),
            },
          },
          { employeeId: { in: [id] } },
          condition,
        ],
      },
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: count.mock.calls[0]![0].where,
        skip: 1,
        take: 1,
        orderBy: [{ workDate: 'desc' }, { checkInAt: 'desc' }, { id: 'desc' }],
      }),
    );
  },
);

it('reuses personal range validation and rejects malformed or oversized internal filters', async () => {
  const { service, count } = setup();
  for (const query of [
    { from: '2026-02-30' },
    { from: '2026-12-19' },
    { from: '2025-01-01' },
    { to: ['2026-12-18'] },
    { page: '0' },
    { limit: '101' },
    { status: 'BELUM_ABSEN' },
    { status: ['SELESAI'] },
    { sort: 'name' },
    { order: 'desc' },
    { sort: 'checkOut', order: 'DESC' },
    { sort: ['workDate', 'checkIn'] },
    { sort: 'checkIn', order: ['asc', 'desc'] },
  ])
    await expect(service.list(query, {})).rejects.toBeInstanceOf(
      BadRequestException,
    );
  for (const body of [
    null,
    [],
    { extra: true },
    { employeeIds: ['bad'] },
    { employeeIds: Array(1001).fill(id) },
  ])
    await expect(service.list({}, body)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  expect(count).not.toHaveBeenCalled();
  await expect(
    service.list({ from: '2025-12-18', to: '2026-12-18' }, {}),
  ).resolves.toMatchObject({ range: { from: '2025-12-18' } });
});

it('authorizes detail in the database for owner or HR and conceals other owners', async () => {
  const { service, findFirst } = setup();
  const row = {
    id,
    employeeId: id,
    workDate: new Date('2026-12-17'),
    checkInAt: new Date('2026-12-17T01:00:00Z'),
    checkOutAt: null,
    evidences: [],
  };
  findFirst.mockImplementation(
    ({ where }: { where: { employeeId?: string } }) =>
      Promise.resolve(
        !where.employeeId || where.employeeId === id ? row : null,
      ),
  );
  expect(await service.detail(id, id, 'EMPLOYEE')).toMatchObject({
    attendanceId: id,
    status: 'BELUM_LENGKAP',
    employeeId: id,
  });
  await expect(service.detail(id, other, 'EMPLOYEE')).rejects.toMatchObject({
    status: 404,
    response: { code: 'NOT_FOUND' },
  });
  expect(await service.detail(id, other, 'HR_ADMIN')).toMatchObject({
    attendanceId: id,
  });
  for (const args of [
    ['bad', id, 'EMPLOYEE'],
    [id, 'bad', 'HR_ADMIN'],
    [id, id, 'bad'],
  ])
    await expect(
      service.detail(args[0]!, args[1]!, args[2]!),
    ).rejects.toBeInstanceOf(BadRequestException);
});

it('keeps an empty employee filter in both SQL queries', async () => {
  const { service, count, findMany } = setup();
  await expect(service.list({}, { employeeIds: [] })).resolves.toMatchObject({
    data: [],
    meta: { total: 0 },
  });
  expect(count.mock.calls[0]![0].where).toMatchObject({
    AND: [{}, { employeeId: { in: [] } }],
  });
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({ where: count.mock.calls[0]![0].where }),
  );
});

it('reports expired evidence while concealing any remaining location metadata', async () => {
  const { service, findFirst } = setup();
  const toNumber = jest.fn(() => 1);
  findFirst.mockResolvedValue({
    id,
    employeeId: id,
    workDate: new Date('2026-12-17'),
    checkInAt: new Date('2026-12-17T01:00:00Z'),
    checkOutAt: null,
    evidences: [
      {
        type: 'CHECK_IN',
        deletedAt: new Date('2026-12-18'),
        latitude: { toNumber },
        longitude: { toNumber },
        accuracyM: { toNumber },
      },
    ],
  });
  expect(await service.detail(id, id, 'EMPLOYEE')).toMatchObject({
    evidence: [],
    expiredEvidence: ['CHECK_IN'],
    checkInLocation: null,
    checkOutLocation: null,
  });
  expect(toNumber).not.toHaveBeenCalled();
});
