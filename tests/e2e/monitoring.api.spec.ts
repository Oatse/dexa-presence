import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { APIRequestContext } from '@playwright/test';
import type {
  AttendanceToday,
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
  login,
  actor,
  problem,
  hrPassword,
  sql,
} from './support.js';

const synthetic = readFileSync(
  new URL('./fixtures/synthetic.jpg', import.meta.url),
);
const fixtureIds = Array.from(
  { length: 13 },
  (_, i) => `10000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
);
function removeRoster() {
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
