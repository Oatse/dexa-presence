import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { APIRequestContext } from '@playwright/test';
import type {
  AttendanceToday,
  AttendanceRecordsResponse,
  AttendanceDetail,
  MonitoringSummary,
  CheckInReceipt,
  MonitoringTodayResponse,
} from '../../packages/contracts/src/index.js';
import {
  test,
  expect,
  prepareSeed,
  restoreSeed,
  resetAttendance,
  baseURL,
  attendanceLocation,
  login,
  actor,
  problem,
  hrPassword,
  sql,
  attendanceSql,
} from './support.js';

const synthetic = readFileSync(
  new URL('./fixtures/synthetic.jpg', import.meta.url),
);
const fixtureIds = Array.from(
  { length: 13 },
  (_, i) => `10000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
);
function removeRoster() {
  attendanceSql(
    `DELETE FROM attendances WHERE employee_id IN (${fixtureIds.map((id) => `'${id}'`).join(',')})`,
  );
  sql(
    `DELETE FROM employees WHERE id IN (${fixtureIds.map((id) => `'${id}'`).join(',')})`,
  );
}
test.beforeEach(() => {
  prepareSeed();
  resetAttendance();
  removeRoster();
});
test.afterEach(() => {
  removeRoster();
  restoreSeed();
});

async function checkIn(request: APIRequestContext, csrfToken: string) {
  const response = await request.post('/api/v1/attendances/check-in', {
    headers: {
      Origin: baseURL,
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': randomUUID(),
    },
    multipart: {
      location: attendanceLocation,
      photo: {
        name: 'synthetic.jpg',
        mimeType: 'image/jpeg',
        buffer: synthetic,
      },
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as CheckInReceipt;
}

test('HR monitoring matches employee time and photos are restricted to owner or HR', async ({
  request,
  playwright,
}) => {
  const employee = await actor(await login(request));
  const receipt = await checkIn(request, employee.csrfToken);
  const todayResponse = await request.get('/api/v1/attendances/me/today');
  expect(todayResponse.status()).toBe(200);
  const today = (await todayResponse.json()) as AttendanceToday;
  const hrRequest = await playwright.request.newContext({ baseURL });
  try {
    const hr = await actor(
      await login(hrRequest, 'hr@example.com', hrPassword),
    );
    const monitoring = await hrRequest.get('/api/v1/monitoring/today');
    expect(monitoring.status()).toBe(200);
    const body = (await monitoring.json()) as MonitoringTodayResponse;
    expect(
      body.data.find((row) => row.employeeId === employee.employeeId),
    ).toMatchObject({
      attendanceId: receipt.attendanceId,
      status: 'SEDANG_BEKERJA',
      checkInAt: today.checkInAt,
      evidence: ['CHECK_IN'],
    });
    expect(
      body.data.find((row) => row.employeeId === hr.employeeId),
    ).toMatchObject({ status: 'BELUM_ABSEN', checkInAt: null, evidence: [] });
    for (const client of [request, hrRequest]) {
      const detail = await client.get(
        `/api/v1/attendances/${receipt.attendanceId}`,
      );
      expect(detail.status()).toBe(200);
      expect(await detail.json()).toMatchObject({
        attendanceId: receipt.attendanceId,
        employee: { employeeId: employee.employeeId },
      });
      const photo = await client.get(
        `/api/v1/attendances/${receipt.attendanceId}/evidences/check-in`,
      );
      expect(photo.status()).toBe(200);
      expect(photo.headers()['content-type']).toBe('image/jpeg');
      expect(photo.headers()['cache-control']).toBe('private, no-store');
      expect(photo.headers()['x-content-type-options']).toBe('nosniff');
      expect((await photo.body()).subarray(0, 2)).toEqual(
        Buffer.from([0xff, 0xd8]),
      );
    }
    const hrReceipt = await checkIn(hrRequest, hr.csrfToken);
    await problem(
      await request.get(
        `/api/v1/attendances/${hrReceipt.attendanceId}/evidences/check-in`,
        {
          headers: {
            'X-Actor-Role': 'HR_ADMIN',
            'X-Actor-Employee-Id': hr.employeeId,
          },
        },
      ),
      404,
      'NOT_FOUND',
    );
    await problem(
      await request.get('/api/v1/monitoring/today'),
      403,
      'FORBIDDEN',
    );
    for (const path of ['/api/v1/monitoring/summary', '/api/v1/attendances'])
      await problem(await request.get(path), 403, 'FORBIDDEN');
    await problem(
      await request.get(`/api/v1/attendances/${hrReceipt.attendanceId}`, {
        headers: {
          'X-Actor-Role': 'HR_ADMIN',
          'X-Actor-Employee-Id': hr.employeeId,
        },
      }),
      404,
      'NOT_FOUND',
    );
    await problem(
      await request.get(
        `/api/v1/attendances/${receipt.attendanceId}/evidences/check-out`,
      ),
      404,
      'NOT_FOUND',
    );
    for (const query of ['page=0', 'limit=0', 'limit=101', 'page=1.5'])
      await problem(
        await hrRequest.get(`/api/v1/monitoring/today?${query}`),
        400,
        'VALIDATION_FAILED',
      );
  } finally {
    await hrRequest.dispose();
  }
});

test('eligible roster excludes inactive and future joiners before stable pagination', async ({
  request,
}) => {
  await actor(await login(request, 'hr@example.com', hrPassword));
  // Other specs add employees too, so count relative to the roster before the fixtures.
  const before = (await (
    await request.get('/api/v1/monitoring/today?limit=1')
  ).json()) as MonitoringTodayResponse;
  for (const [index, id] of fixtureIds.entries()) {
    const status = index === 11 ? 'INACTIVE' : 'ACTIVE';
    const joinDate =
      index === 12
        ? "DATE_ADD(DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+07:00')), INTERVAL 1 DAY)"
        : "DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+07:00'))";
    sql(
      `INSERT INTO employees (id, full_name, work_email, department_id, job_title, join_date, status, created_at, updated_at) SELECT '${id}', 'Synthetic Roster ${index}', 'roster-${index}@example.com', department_id, 'Synthetic Role', ${joinDate}, '${status}', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3) FROM employees WHERE work_email = 'hr@example.com'`,
    );
  }
  const total = before.meta.total + 11;
  const pages: MonitoringTodayResponse[] = [];
  for (let page = 1; page <= Math.ceil(total / 10); page++) {
    const response = await request.get(`/api/v1/monitoring/today?page=${page}`);
    expect(response.status()).toBe(200);
    pages.push((await response.json()) as MonitoringTodayResponse);
  }
  expect(pages[0]!.meta).toEqual({
    page: 1,
    limit: 10,
    total,
    totalPages: Math.ceil(total / 10),
  });
  const rows = pages.flatMap((page) => page.data);
  expect(new Set(rows.map((row) => row.employeeId)).size).toBe(total);
  expect(rows.map((row) => Number(row.nik.slice(4)))).toEqual(
    rows.map((row) => Number(row.nik.slice(4))).sort((a, b) => a - b),
  );
  expect(rows.map((row) => row.employeeId)).not.toContain(fixtureIds[11]);
  expect(rows.map((row) => row.employeeId)).not.toContain(fixtureIds[12]);
  for (const id of fixtureIds.slice(0, 11))
    expect(rows.find((row) => row.employeeId === id)).toMatchObject({
      status: 'BELUM_ABSEN',
      checkInAt: null,
    });
});

test('filtered summary reconciles with every roster page and history keeps deactivated employees with current names', async ({
  request,
}) => {
  await actor(await login(request, 'hr@example.com', hrPassword));
  const departmentId = sql(
    "SELECT department_id FROM employees WHERE work_email = 'hr@example.com'",
  );
  for (const [index, id] of fixtureIds.slice(0, 11).entries()) {
    sql(`INSERT INTO employees (id, full_name, work_email, department_id, job_title, join_date, status, created_at, updated_at)
      VALUES ('${id}', 'Synthetic V09 ${index}', 'v09-${index}@example.com', '${departmentId}', 'Test', '2020-01-01', 'ACTIVE', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`);
  }
  const today = "DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+07:00'))";
  const recordId = '31000000-0000-4000-8000-000000000001';
  attendanceSql(`INSERT INTO attendances (id, employee_id, work_date, check_in_at, check_out_at, created_at, updated_at)
    VALUES ('${recordId}', '${fixtureIds[0]}', ${today}, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3), UTC_TIMESTAMP(3), UTC_TIMESTAMP(3)),
    ('31000000-0000-4000-8000-000000000002', '${fixtureIds[1]}', ${today}, UTC_TIMESTAMP(3), NULL, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`);
  const filters = `q=Synthetic%20V09&departmentId=${departmentId}`;
  const summaryResponse = await request.get(
    `/api/v1/monitoring/summary?${filters}`,
  );
  expect(summaryResponse.status()).toBe(200);
  const summary = (await summaryResponse.json()) as MonitoringSummary;
  const rows: MonitoringTodayResponse['data'] = [];
  for (let page = 1; page <= 4; page++) {
    const response = await request.get(
      `/api/v1/monitoring/today?${filters}&page=${page}&limit=3`,
    );
    expect(response.status()).toBe(200);
    const result = (await response.json()) as MonitoringTodayResponse;
    rows.push(...result.data);
    expect(result.meta.total).toBe(11);
  }
  expect(summary).toEqual({
    workDate: summary.workDate,
    total: rows.length,
    belumAbsen: rows.filter((row) => row.status === 'BELUM_ABSEN').length,
    sedangBekerja: rows.filter((row) => row.status === 'SEDANG_BEKERJA').length,
    selesai: rows.filter((row) => row.status === 'SELESAI').length,
  });
  expect(summary).toMatchObject({
    total: 11,
    belumAbsen: 9,
    sedangBekerja: 1,
    selesai: 1,
  });
  const finished = await request.get(
    `/api/v1/monitoring/today?${filters}&status=SELESAI&limit=1`,
  );
  expect(finished.status()).toBe(200);
  expect(await finished.json()).toMatchObject({
    data: [{ attendanceId: recordId }],
    meta: { total: 1 },
  });

  sql(
    `UPDATE employees SET status = 'INACTIVE', full_name = 'Synthetic V09 Renamed' WHERE id = '${fixtureIds[0]}'`,
  );
  const historyResponse = await request.get(
    `/api/v1/attendances?q=Synthetic%20V09%20Renamed&departmentId=${departmentId}`,
  );
  expect(historyResponse.status()).toBe(200);
  const history = (await historyResponse.json()) as AttendanceRecordsResponse;
  expect(history.meta.total).toBe(1);
  expect(history.data[0]).toMatchObject({
    attendanceId: recordId,
    employee: {
      employeeId: fixtureIds[0],
      fullName: 'Synthetic V09 Renamed',
      status: 'INACTIVE',
    },
  });
  const detailResponse = await request.get(`/api/v1/attendances/${recordId}`);
  expect(detailResponse.status()).toBe(200);
  const detail = (await detailResponse.json()) as AttendanceDetail;
  expect(detail).toEqual({
    ...history.data[0],
    checkInLocation: null,
    checkOutLocation: null,
  });
  expect(
    (
      (await (
        await request.get(`/api/v1/monitoring/summary?${filters}`)
      ).json()) as MonitoringSummary
    ).total,
  ).toBe(10);
});
