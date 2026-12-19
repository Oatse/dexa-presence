import {
  BadRequestException,
  GatewayTimeoutException,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type {
  AttendanceRecord,
  AttendanceTodayBatch,
  EligibleEmployee,
} from '@dexa/contracts';
import { MonitoringController } from '../src/modules/monitoring/monitoring.controller';
import { RecordsController } from '../src/modules/attendance/records.controller';
import { InternalClient } from '../src/clients/internal.client';
import type { AuthRequest } from '../src/common/session.guard';

const id = (n: number) =>
  `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const req = {
  id: 'request',
  actor: { employeeId: id(1), role: 'HR_ADMIN' },
} as AuthRequest;
const workDate = '2026-12-18';
const roster: EligibleEmployee[] = Array.from({ length: 205 }, (_, index) => ({
  employeeId: id(index + 1),
  nik: `EMP-${index}`,
  fullName: `Current ${index}`,
  department: 'Current department',
}));

function setup() {
  const eligible = jest.fn((page: string, limit: string) =>
    Promise.resolve({
      data: roster.slice(
        (Number(page) - 1) * Number(limit),
        Number(page) * Number(limit),
      ),
      meta: {
        page: Number(page),
        limit: Number(limit),
        total: roster.length,
        totalPages: Math.ceil(roster.length / Number(limit)),
      },
    }),
  );
  const attendance = jest.fn(
    (request: {
      data: { employeeIds: string[] };
    }): Promise<AttendanceTodayBatch> =>
      Promise.resolve({
        workDate,
        rows: request.data.employeeIds
          .filter((employeeId) => Number(employeeId.slice(-12)) % 2 === 0)
          .map((employeeId) => ({
            employeeId,
            attendanceId: employeeId,
            status:
              Number(employeeId.slice(-12)) % 4 === 0
                ? 'SELESAI'
                : 'SEDANG_BEKERJA',
            checkInAt: `${workDate}T01:00:00Z`,
            checkOutAt: null,
            durationSeconds: null,
            evidence: [],
          })),
      }),
  );
  const client = { eligible, attendance, workforce: jest.fn() };
  return {
    client,
    controller: new MonitoringController(client as unknown as InternalClient),
  };
}

it('filters status before pagination, counts the whole filtered roster and bounds all batches', async () => {
  const { client, controller } = setup();
  const result = await controller.today(req, {
    q: 'Current',
    departmentId: id(9),
    status: 'SEDANG_BEKERJA',
    page: '2',
    limit: '10',
  });
  expect(result.meta).toEqual({ page: 2, limit: 10, total: 51, totalPages: 6 });
  expect(result.data).toHaveLength(10);
  expect(result.data[0]?.employeeId).toBe(id(42));
  expect(result.data.every((row) => row.status === 'SEDANG_BEKERJA')).toBe(
    true,
  );
  expect(client.eligible.mock.calls.map((args) => args.slice(0, 2))).toEqual([
    ['1', '100'],
    ['2', '100'],
    ['3', '100'],
  ]);
  expect(client.eligible).toHaveBeenCalledWith('1', '100', req.id, {
    q: 'Current',
    departmentId: id(9),
  });
  expect(
    client.attendance.mock.calls.map(([call]) => call.data.employeeIds.length),
  ).toEqual([100, 100, 5]);
  expect(await controller.summary(req, { q: 'Current' })).toEqual({
    workDate,
    total: 205,
    belumAbsen: 103,
    sedangBekerja: 51,
    selesai: 51,
  });
});

it.each([new ServiceUnavailableException(), new GatewayTimeoutException()])(
  'propagates Attendance outages for both roster routes, including an empty roster',
  async (error) => {
    const { client, controller } = setup();
    client.attendance.mockRejectedValue(error);
    for (const run of [
      () => controller.today(req, {}),
      () => controller.summary(req, {}),
    ]) {
      await expect(run()).rejects.toBe(error);
    }
    client.eligible.mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 100, total: 0, totalPages: 0 },
    });
    await expect(controller.summary(req, {})).rejects.toBe(error);
  },
);

it.each([
  { status: 'BELUM_LENGKAP' },
  { page: '0' },
  { limit: '101' },
  { q: ['bad'] },
  { departmentId: 'bad' },
  { extra: 'bad' },
])('validates today query %j before calls', async (query) => {
  const { client, controller } = setup();
  await expect(controller.today(req, query)).rejects.toBeInstanceOf(
    BadRequestException,
  );
  expect(client.eligible).not.toHaveBeenCalled();
});

const employee: AttendanceRecord['employee'] = {
  employeeId: id(10),
  nik: 'EMP-10',
  fullName: 'Renamed now',
  department: 'Transferred now',
  status: 'INACTIVE',
};
const row = {
  attendanceId: id(20),
  employeeId: employee.employeeId,
  workDate,
  status: 'SELESAI',
  checkInAt: `${workDate}T01:00:00Z`,
  checkOutAt: `${workDate}T09:00:00Z`,
  durationSeconds: 28800,
  evidence: [],
};

it('joins inactive history to current names with one directory batch', async () => {
  const workforce = jest
    .fn<Promise<unknown>, [object, string]>()
    .mockResolvedValueOnce([employee.employeeId])
    .mockResolvedValueOnce([employee]);
  const attendance = jest.fn().mockResolvedValue({
    data: [row],
    meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
    range: { from: workDate, to: workDate },
  });
  const controller = new RecordsController({
    workforce,
    attendance,
  } as unknown as InternalClient);
  const result = await controller.list(req, {
    q: 'Renamed',
    departmentId: id(9),
    from: workDate,
    to: workDate,
  });
  expect(result.data).toEqual([
    {
      attendanceId: row.attendanceId,
      workDate,
      status: 'SELESAI',
      checkInAt: row.checkInAt,
      checkOutAt: row.checkOutAt,
      durationSeconds: 28800,
      evidence: [],
      employee,
    },
  ]);
  expect(attendance).toHaveBeenCalledWith(
    expect.objectContaining({ data: { employeeIds: [employee.employeeId] } }),
    req.actor.employeeId,
    req.id,
  );
  expect(workforce).toHaveBeenNthCalledWith(
    2,
    {
      method: 'POST',
      path: '/employees/batch',
      data: { ids: [employee.employeeId] },
    },
    req.id,
  );
});

it('reports Attendance outage even when the employee filter matches nobody', async () => {
  const attendance = jest
    .fn()
    .mockRejectedValue(
      new ServiceUnavailableException({ code: 'UPSTREAM_UNAVAILABLE' }),
    );
  const controller = new RecordsController({
    workforce: jest.fn().mockResolvedValue([]),
    attendance,
  } as unknown as InternalClient);
  await expect(controller.list(req, { q: 'missing' })).rejects.toMatchObject({
    status: 503,
    response: { code: 'UPSTREAM_UNAVAILABLE' },
  });
  expect(attendance).toHaveBeenCalledWith(
    expect.objectContaining({ data: { employeeIds: [] } }),
    req.actor.employeeId,
    req.id,
  );
});

it.each(['today', 'summary'] as const)(
  'rejects mixed business dates across %s batches',
  async (endpoint) => {
    const { client, controller } = setup();
    client.attendance
      .mockResolvedValueOnce({ workDate, rows: [] })
      .mockResolvedValueOnce({ workDate: '2026-12-19', rows: [] });
    await expect(controller[endpoint](req, {})).rejects.toMatchObject({
      status: 503,
      response: { code: 'UPSTREAM_UNAVAILABLE' },
    });
    expect(client.attendance).toHaveBeenCalledTimes(2);
  },
);

it('forwards only the resolved detail actor/role, preserves 404, and validates UUID', async () => {
  const attendance = jest.fn().mockResolvedValue({
    ...row,
    checkInLocation: {
      latitude: -6,
      longitude: 106,
      accuracyM: 12,
      altitudeM: null,
      deviceCapturedAt: null,
    },
    checkOutLocation: null,
  });
  const workforce = jest.fn().mockResolvedValue([employee]);
  const controller = new RecordsController({
    workforce,
    attendance,
  } as unknown as InternalClient);
  for (const role of ['EMPLOYEE', 'HR_ADMIN'] as const) {
    const actorReq = { ...req, actor: { ...req.actor, role } } as AuthRequest;
    expect(
      (await controller.detail(actorReq, row.attendanceId)).employee,
    ).toEqual(employee);
    expect(await controller.detail(actorReq, row.attendanceId)).toMatchObject({
      checkInLocation: { latitude: -6 },
      checkOutLocation: null,
    });
    expect(attendance).toHaveBeenLastCalledWith(
      {
        method: 'GET',
        path: `/${row.attendanceId}`,
        headers: { 'X-Actor-Role': role },
      },
      req.actor.employeeId,
      req.id,
    );
  }
  attendance.mockRejectedValueOnce(
    new HttpException({ code: 'NOT_FOUND' }, 404),
  );
  await expect(controller.detail(req, row.attendanceId)).rejects.toMatchObject({
    status: 404,
  });
  await expect(controller.detail(req, 'records')).rejects.toBeInstanceOf(
    BadRequestException,
  );
});

it.each([new ServiceUnavailableException(), new GatewayTimeoutException()])(
  'never returns empty history/detail on Attendance outage',
  async (error) => {
    const controller = new RecordsController({
      attendance: jest.fn().mockRejectedValue(error),
      workforce: jest.fn(),
    } as unknown as InternalClient);
    await expect(controller.list(req, {})).rejects.toBe(error);
    await expect(controller.detail(req, id(20))).rejects.toBe(error);
  },
);
