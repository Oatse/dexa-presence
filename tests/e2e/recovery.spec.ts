import {
  test,
  expect,
  prepareSeed,
  restoreSeed,
  hrPassword,
} from './support.js';
import { signIn } from './ux-support.js';

test.beforeEach(() => {
  prepareSeed();
  test.info().annotations.push({
    type: 'expected-network-errors',
    description:
      'Deliberate offline, expired-session, throttling and gateway failures.',
  });
});
test.afterEach(restoreSeed);

const surfaces = [
  ['/beranda', '**/api/v1/attendances/me/today', 'Absensi hari ini'],
  [
    '/riwayat',
    '**/api/v1/attendances/me?*',
    'Belum ada absensi pada rentang ini.',
  ],
  ['/karyawan', '**/api/v1/employees?*', 'Tidak ada karyawan yang cocok.'],
  ['/monitoring', '**/api/v1/monitoring/today?*', 'Total karyawan'],
  [
    '/monitoring?tab=riwayat',
    '**/api/v1/attendances?*',
    'Tidak ada absensi pada rentang ini.',
  ],
] as const;

for (const [path, endpoint, ready] of surfaces) {
  test(`retry recovers offline and gateway failures on ${path}`, async ({
    page,
  }) => {
    await page.goto('/profil');
    await signIn(page, 'hr@example.com', hrPassword);
    await expect(page).toHaveURL(/\/profil$/);
    for (const status of [0, 502, 503, 504]) {
      await page.route(endpoint, (route) =>
        status === 0
          ? route.abort('internetdisconnected')
          : route.fulfill({
              status,
              contentType: 'text/html',
              body: 'Gateway unavailable',
            }),
      );
      await page.goto(path);
      const error = page.getByRole('alert').filter({
        has: page.getByRole('button', { name: 'Coba lagi', exact: true }),
      });
      await expect(error).toBeVisible();
      await page.unroute(endpoint);
      await error
        .getByRole('button', { name: 'Coba lagi', exact: true })
        .click();
      await expect(error).toHaveCount(0);
      await expect(
        page
          .getByRole('table')
          .or(page.getByText(ready, { exact: true }))
          .first(),
      ).toBeVisible();
    }
  });
}

test('protected request expiry preserves current path and query through login', async ({
  page,
}) => {
  await page.goto('/profil');
  await signIn(page, 'hr@example.com', hrPassword);
  await expect(page).toHaveURL(/\/profil$/);
  await page.route('**/api/v1/employees?*', (route) =>
    route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } }),
  );
  // Navigate in the mounted shell so auth/me is still cached.
  await page.getByRole('link', { name: 'Data Karyawan', exact: true }).click();
  await expect(page).toHaveURL(/\/masuk\?tujuan=%2Fkaryawan$/);
  await page.unroute('**/api/v1/employees?*');
  await signIn(page, 'hr@example.com', hrPassword);
  await expect(page).toHaveURL(/\/karyawan$/);
  await page.getByLabel('Cari', { exact: true }).fill('Budi');
  await page.getByRole('button', { name: 'Terapkan', exact: true }).click();
  await expect(page).toHaveURL(/q=Budi/);
  await page.route('**/api/v1/employees?*', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'text/plain',
      body: 'Unauthorized',
    }),
  );
  await page.reload();
  await expect(page).toHaveURL(/\/masuk\?tujuan=%2Fkaryawan%3Fq%3DBudi$/);
  await page.unroute('**/api/v1/employees?*');
  await signIn(page, 'hr@example.com', hrPassword);
  await expect(page).toHaveURL(/\/karyawan\?q=Budi$/);
});

test('login honors Retry-After and blocks duplicate pending submissions', async ({
  page,
}) => {
  await page.goto('/masuk');
  let requests = 0;
  let release: () => void = () => undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/auth/login', async (route) => {
    requests++;
    await pending;
    await route.fulfill({
      status: 429,
      headers: { 'Retry-After': '121' },
      json: { code: 'RATE_LIMITED' },
    });
  });
  await signIn(page, 'hr@example.com', hrPassword);
  const submit = page.getByRole('button', { name: 'Sedang masuk…' });
  await expect(submit).toBeDisabled();
  await page.keyboard.press('Enter');
  await expect(submit).toBeDisabled();
  expect(requests).toBe(1);
  release();
  await expect(
    page.getByText('Terlalu banyak percobaan. Coba lagi dalam 3 menit.'),
  ).toBeVisible();
  expect(requests).toBe(1);
});

test('retry recovers when the browser goes offline before protected navigation', async ({
  page,
  context,
}) => {
  await page.goto('/profil');
  await signIn(page, 'hr@example.com', hrPassword);
  await expect(page).toHaveURL(/\/profil$/);
  for (const label of [
    'Beranda',
    'Riwayat',
    'Data Karyawan',
    'Monitoring',
    'Riwayat monitoring',
  ]) {
    await context.setOffline(false);
    await page.goto(label === 'Riwayat monitoring' ? '/monitoring' : '/profil');
    await expect(
      page.getByRole('navigation', { name: 'Navigasi utama' }),
    ).toBeVisible();
    await context.setOffline(true);
    const link =
      label === 'Riwayat monitoring'
        ? page
            .getByRole('navigation', { name: 'Tampilan monitoring' })
            .getByRole('link', { name: 'Riwayat', exact: true })
        : page
            .getByRole('navigation', { name: 'Navigasi utama' })
            .getByRole('link', { name: label, exact: true });
    await link.click();
    const error = page.getByRole('alert').filter({
      has: page.getByRole('button', { name: 'Coba lagi', exact: true }),
    });
    await expect(error.first()).toBeVisible();
    await context.setOffline(false);
    for (
      let remaining = await error.count();
      remaining > 0;
      remaining = await error.count()
    ) {
      await error
        .first()
        .getByRole('button', { name: 'Coba lagi', exact: true })
        .click();
      await expect.poll(() => error.count()).toBeLessThan(remaining);
    }
    for (const name of ['Muat ulang ringkasan', 'Muat ulang departemen']) {
      const retry = page.getByRole('button', { name, exact: true });
      if (await retry.isVisible()) {
        await retry.click();
        await expect(retry).toHaveCount(0);
      }
    }
  }
});

test('late history responses preserve filters being edited', async ({
  page,
}) => {
  await page.goto('/profil');
  await signIn(page, 'hr@example.com', hrPassword);
  await expect(page).toHaveURL(/\/profil$/);
  for (const [path, endpoint, label, value] of [
    ['/riwayat', '**/api/v1/attendances/me?*', 'Dari', '2026-12-01'],
    ['/monitoring?tab=riwayat', '**/api/v1/attendances?*', 'Cari', 'Budi'],
  ] as const) {
    let release: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(endpoint, async (route) => {
      await pending;
      await route.continue();
    });
    await page.goto(path);
    const input = page.getByLabel(label, { exact: true });
    await input.fill(value);
    release();
    await expect(
      page.getByRole('table').or(
        page.getByText('Belum ada absensi pada rentang ini.', {
          exact: true,
        }),
      ),
    ).toBeVisible();
    await expect(input).toHaveValue(value);
    await page.unroute(endpoint);
  }
});
