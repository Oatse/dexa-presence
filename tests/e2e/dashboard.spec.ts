import { randomUUID } from 'node:crypto';
import type {
  AttendanceHistoryResponse,
  AttendanceToday,
  MonitoringSummary,
} from '../../packages/contracts/src/index.js';
import {
  test,
  expect,
  prepareSeed,
  resetAttendance,
  attendanceSql,
  restoreSeed,
  hrPassword,
  employeePassword,
} from './support.js';
import {
  EMPLOYEE_ID,
  HR_EMPLOYEE_ID,
} from '../../apps/workforce-service/prisma/fixture-ids.js';
import { signIn, audit, tabTo } from './ux-support.js';

test.beforeEach(() => {
  prepareSeed();
  resetAttendance();
});
test.afterEach(() => {
  resetAttendance();
  restoreSeed();
});

for (const hr of [false, true]) {
  test(`dashboard uses real personal history and ${hr ? 'HR' : 'employee'} access`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const employeeId = hr ? HR_EMPLOYEE_ID : EMPLOYEE_ID;
    for (let daysAgo = 1; daysAgo <= 6; daysAgo++) {
      const date = `DATE_SUB(DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+07:00')), INTERVAL ${daysAgo} DAY)`;
      attendanceSql(
        `INSERT INTO attendances (id, employee_id, work_date, check_in_at, check_out_at, created_at, updated_at) VALUES ('${randomUUID()}', '${employeeId}', ${date}, TIMESTAMP(${date}, '01:00:00'), ${daysAgo === 2 ? 'NULL' : `TIMESTAMP(${date}, '09:00:00')`}, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`,
      );
    }
    await page.goto('/beranda');
    await signIn(
      page,
      hr ? 'hr@example.com' : 'budi@example.com',
      hr ? hrPassword : employeePassword,
    );
    await expect(
      page.getByRole('heading', { name: 'Beranda', exact: true }),
    ).toBeVisible();
    const response = await page.request.get('/api/v1/attendances/me?limit=100');
    expect(response.status()).toBe(200);
    const history = (await response.json()) as AttendanceHistoryResponse;
    expect(history.data).toHaveLength(6);
    const todayResponse = await page.request.get(
      '/api/v1/attendances/me/today',
    );
    expect(todayResponse.status()).toBe(200);
    expect(((await todayResponse.json()) as AttendanceToday).status).toBe(
      'BELUM_ABSEN',
    );
    const personal = page.getByRole('region', { name: '30 hari terakhir' });
    const completed = history.data.filter((row) => row.status === 'SELESAI');
    const durations = completed.flatMap((row) =>
      row.durationSeconds === null ? [] : [row.durationSeconds],
    );
    const seconds = durations.length
      ? durations.reduce((sum, value) => sum + value, 0) / durations.length
      : null;
    for (const [label, value] of [
      ['Hari selesai', String(completed.length)],
      [
        'Hari belum lengkap',
        String(
          history.data.filter((row) => row.status === 'BELUM_LENGKAP').length,
        ),
      ],
      [
        'Rata-rata durasi',
        seconds === null
          ? '—'
          : `${Math.floor(seconds / 3600)} j ${Math.floor((seconds % 3600) / 60)} m`,
      ],
    ]) {
      await expect(
        personal
          .locator('dl > div')
          .filter({ has: page.getByText(label!, { exact: true }) })
          .locator('dd'),
      ).toHaveText(value!);
    }
    const recent = page.getByRole('region', { name: 'Riwayat terbaru' });
    await expect(recent.getByRole('listitem')).toHaveCount(
      Math.min(history.data.length, 5),
    );
    await expect(
      recent.getByRole('link', { name: 'Lihat semua' }),
    ).toHaveAttribute('href', '/riwayat');
    const office = page.getByRole('region', { name: 'Hari ini di kantor' });
    if (hr) {
      const result = await page.request.get('/api/v1/monitoring/summary');
      expect(result.status()).toBe(200);
      const summary = (await result.json()) as MonitoringSummary;
      await expect(office.locator('dd')).toHaveText(
        [
          summary.total,
          summary.belumAbsen,
          summary.sedangBekerja,
          summary.selesai,
        ].map(String),
      );
      await expect(
        office.getByRole('link', { name: 'Monitoring' }),
      ).toHaveAttribute('href', '/monitoring');
    } else await expect(office).toHaveCount(0);
    const today = page.getByRole('region', { name: 'Absensi hari ini' });
    await expect(today.getByText('Belum Absen')).toBeVisible();
    const todayBox = (await today.boundingBox())!;
    const personalBox = (await personal.boundingBox())!;
    const recentBox = (await recent.boundingBox())!;
    // Today leads the first row; the duration chart sits alongside it.
    expect(personalBox.x).toBeGreaterThan(todayBox.x + todayBox.width);
    expect(todayBox.width).toBeGreaterThan(personalBox.width);
    expect(Math.abs(personalBox.y - todayBox.y)).toBeLessThan(2);
    expect(recentBox.x).toBe(todayBox.x);
    expect(recentBox.y).toBeGreaterThanOrEqual(
      Math.max(
        todayBox.y + todayBox.height,
        personalBox.y + personalBox.height,
      ) + 15,
    );
    expect(personalBox.x + personalBox.width - todayBox.x).toBeGreaterThan(
      1000,
    );
    // Actions follow the check-in times directly, rather than pinning to an empty cell.
    const timesBox = (await today.locator('dl').boundingBox())!;
    const actionBox = (await today
      .getByRole('button', { name: 'Absen Masuk' })
      .boundingBox())!;
    expect(actionBox.y - timesBox.y - timesBox.height).toBeCloseTo(24, 0);
    if (hr) {
      const officeBox = (await office.boundingBox())!;
      expect(officeBox.x).toBe(personalBox.x);
      expect(Math.abs(officeBox.y - recentBox.y)).toBeLessThan(2);
      // The summary keeps its natural height instead of stretching beside five records.
      expect(officeBox.height).toBeLessThan(recentBox.height);
    }
    await audit(page, `dashboard-desktop-${hr ? 'hr' : 'employee'}`);
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileToday = (await today.boundingBox())!;
    const mobilePersonal = (await personal.boundingBox())!;
    const mobileRecent = (await recent.boundingBox())!;
    expect(mobilePersonal.y).toBeGreaterThan(
      mobileToday.y + mobileToday.height,
    );
    expect(mobileRecent.y).toBeGreaterThan(
      mobilePersonal.y + mobilePersonal.height,
    );
    expect(mobileRecent.x).toBe(mobileToday.x);
    if (hr)
      expect((await office.boundingBox())!.y).toBeGreaterThan(
        mobileRecent.y + mobileRecent.height,
      );
    await audit(page, `dashboard-${hr ? 'hr' : 'employee'}`);
    await expect(
      page.getByRole('button', { name: 'Ciutkan sidebar' }),
    ).toBeHidden();
  });
}

test('desktop rail persists, account popover supports keyboard and outside dismissal, and logout clears the session', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/profil');
  await signIn(page, 'hr@example.com', hrPassword);
  const toggle = page.getByRole('button', { name: 'Ciutkan sidebar' });
  await tabTo(page, toggle);
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('button', { name: 'Perluas sidebar' }),
  ).toHaveAttribute('aria-expanded', 'false');
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Perluas sidebar' }),
  ).toBeVisible();
  const selected = page.getByRole('link', { name: 'Profil', exact: true });
  await expect(selected).toHaveAttribute('title', 'Profil');
  await expect(selected).toHaveAttribute('aria-current', 'page');
  const account = page.getByRole('button', { name: /^Menu akun / });
  await tabTo(page, account);
  await page.keyboard.press('Space');
  const popover = page.getByRole('group', { name: 'Menu akun' });
  await expect(popover.getByRole('button', { name: 'Keluar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
  await expect(account).toBeFocused();
  await account.click();
  await page.getByRole('heading', { name: 'Profil & Keamanan' }).click();
  await expect(popover).toHaveCount(0);
  await expect(account).toBeFocused();
  await page.getByRole('button', { name: 'Perluas sidebar' }).click();
  await account.click();
  await popover.getByRole('button', { name: 'Keluar' }).click();
  await expect(page).toHaveURL(/\/masuk$/);
  expect((await page.request.get('/api/v1/auth/me')).status()).toBe(401);
});
