import type {
  AttendanceHistoryResponse,
  MonitoringSummary,
} from '../../packages/contracts/src/index.js';
import {
  test,
  expect,
  prepareSeed,
  restoreSeed,
  hrPassword,
  employeePassword,
} from './support.js';
import { signIn, audit, tabTo } from './ux-support.js';

test.beforeEach(prepareSeed);
test.afterEach(restoreSeed);

for (const hr of [false, true]) {
  test(`dashboard uses real personal history and ${hr ? 'HR' : 'employee'} access`, async ({
    page,
  }) => {
    await page.goto('/beranda');
    await signIn(
      page,
      hr ? 'hr@example.com' : 'demo-2@example.com',
      hr ? hrPassword : employeePassword,
    );
    await expect(
      page.getByRole('heading', { name: 'Beranda', exact: true }),
    ).toBeVisible();
    const response = await page.request.get('/api/v1/attendances/me?limit=100');
    expect(response.status()).toBe(200);
    const history = (await response.json()) as AttendanceHistoryResponse;
    if (!hr) expect(history.data.length).toBeGreaterThan(10);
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
    await expect(personal.getByRole('listitem')).toHaveCount(
      Math.min(history.data.length, 5),
    );
    await expect(
      personal.getByRole('link', { name: 'Lihat semua' }),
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
    await page.setViewportSize({ width: 390, height: 844 });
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
