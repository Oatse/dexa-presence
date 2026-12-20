import { randomUUID } from 'node:crypto';
import type { AttendanceHistoryResponse } from '../../packages/contracts/src/index.js';
import {
  test,
  expect,
  prepareSeed,
  restoreSeed,
  resetAttendance,
  login,
  actor,
  hrPassword,
  employeePassword,
  baseURL,
  attendanceSql,
} from './support.js';

test.beforeEach(() => {
  prepareSeed();
  resetAttendance();
});
test.afterEach(restoreSeed);

test('both roles read only their own history and inclusive date filters', async ({
  request,
  playwright,
}) => {
  const employee = await actor(await login(request));
  const hrRequest = await playwright.request.newContext({ baseURL });
  try {
    const hr = await actor(
      await login(hrRequest, 'hr@example.com', hrPassword),
    );
    const employeeRow = randomUUID();
    const hrRow = randomUUID();
    for (const [id, employeeId] of [
      [employeeRow, employee.employeeId],
      [hrRow, hr.employeeId],
    ])
      attendanceSql(
        `INSERT INTO attendances (id, employee_id, work_date, check_in_at, created_at, updated_at) VALUES ('${id}', '${employeeId}', '2026-12-01', '2026-12-01 01:00:00', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
      );
    for (const [client, own, other] of [
      [request, employeeRow, hrRow],
      [hrRequest, hrRow, employeeRow],
    ] as const) {
      const result = await client.get(
        '/api/v1/attendances/me?from=2026-12-01&to=2026-12-01',
      );
      expect(result.status()).toBe(200);
      const body = (await result.json()) as AttendanceHistoryResponse;
      expect(body.data.map((row) => row.attendanceId)).toEqual([own]);
      expect(body.data.map((row) => row.attendanceId)).not.toContain(other);
      expect(body.range).toEqual({ from: '2026-12-01', to: '2026-12-01' });
      const outside = await client.get(
        '/api/v1/attendances/me?from=2026-12-02&to=2026-12-02',
      );
      expect(outside.status()).toBe(200);
      expect(
        ((await outside.json()) as AttendanceHistoryResponse).data,
      ).toEqual([]);
    }
  } finally {
    await hrRequest.dispose();
  }
});

test('employee checks in with camera then views today and its protected photo in Riwayat', async ({
  page,
}) => {
  await page.goto('/beranda');
  await page.getByLabel('NIK atau email').fill('budi@example.com');
  await page.getByLabel('Kata sandi', { exact: true }).fill(employeePassword);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await page.getByRole('button', { name: 'Absen Masuk' }).click();
  await expect(page.getByLabel('Pratinjau kamera')).toBeVisible();
  await expect(page.getByText('Lokasi ±20 m', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Ambil foto' }).click();
  await page.getByRole('button', { name: 'Kirim' }).click();
  await expect(page.getByText(/^Absen masuk tercatat pukul/)).toBeVisible();
  const todayResponse = await page.request.get('/api/v1/attendances/me/today');
  const today = (await todayResponse.json()) as { workDate: string };
  await page.getByRole('link', { name: 'Riwayat' }).click();
  await expect(
    page.getByRole('heading', { name: 'Riwayat Absensi' }),
  ).toBeVisible();
  await expect(page.getByLabel('Sampai')).toHaveValue(today.workDate);
  const table = page.getByRole('table');
  await expect(table.getByText('Sedang Bekerja')).toBeVisible();
  await table.getByRole('button', { name: 'Foto masuk' }).click();
  const viewer = page.getByRole('dialog', { name: 'Foto masuk' });
  await expect(viewer.getByRole('img')).toBeVisible();
  await expect
    .poll(() =>
      viewer
        .getByRole('img')
        .evaluate(
          (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
        ),
    )
    .toBe(true);
  await expect(viewer.locator('figcaption')).toContainText(
    /^ABSEN MASUK \| .+ \d\d\.\d\d\.\d\d WIB\./,
  );
});
