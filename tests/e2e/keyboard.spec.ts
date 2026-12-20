import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  test,
  expect,
  prepareSeed,
  restoreSeed,
  removeUxEmployee,
  resetAttendance,
  login,
  actor,
  baseURL,
  attendanceLocation,
  hrPassword,
} from './support.js';
import { signIn, tabTo } from './ux-support.js';

test.beforeEach(prepareSeed);
test.afterEach(restoreSeed);

test('main flows remain keyboard accessible and nested dialogs preserve focus', async ({
  page,
  request,
}) => {
  resetAttendance();
  const employee = await actor(await login(request, 'EMP-000002'));
  const checkIn = await request.post('/api/v1/attendances/check-in', {
    headers: {
      Origin: baseURL,
      'X-CSRF-Token': employee.csrfToken,
      'Idempotency-Key': randomUUID(),
    },
    multipart: {
      location: attendanceLocation,
      photo: {
        name: 'synthetic.jpg',
        mimeType: 'image/jpeg',
        buffer: readFileSync(
          new URL('./fixtures/synthetic.jpg', import.meta.url),
        ),
      },
    },
  });
  expect(checkIn.status()).toBe(201);
  const email = `ux-${randomUUID()}@example.com`;
  try {
    await page.goto('/karyawan');
    await signIn(page, 'hr@example.com', hrPassword);
    const skip = page.getByRole('link', { name: 'Langsung ke konten' });
    await tabTo(page, skip);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    const nav = page.getByRole('navigation', { name: 'Navigasi utama' });
    const monitoring = nav.getByRole('link', {
      name: 'Monitoring',
      exact: true,
    });
    await tabTo(page, monitoring);
    expect(
      await monitoring.evaluate(
        (element) =>
          element.matches(':focus-visible') &&
          getComputedStyle(element).outlineStyle === 'solid' &&
          parseFloat(getComputedStyle(element).outlineWidth) >= 2,
      ),
    ).toBe(true);
    const opener = page.getByRole('button', { name: 'Tambah karyawan' });
    await tabTo(page, opener);
    await page.keyboard.press('Enter');
    const form = page.getByRole('dialog', { name: 'Tambah karyawan' });
    await expect(form.getByLabel('Nama lengkap')).toBeFocused();
    await page.keyboard.type('Karyawan Keyboard');
    await page.keyboard.press('Tab');
    await page.keyboard.type(email);
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Engineer');
    await page.keyboard.press('Tab');
    // ArrowUp initializes each native date segment without relying on text insertion.
    for (const key of [
      'ArrowUp',
      'ArrowRight',
      'ArrowUp',
      'ArrowRight',
      'ArrowUp',
    ])
      await page.keyboard.press(key);
    await expect(form.getByLabel('Tanggal bergabung')).toHaveValue(
      /^[0-9]{4}-01-01$/,
    );
    await tabTo(
      page,
      form.getByRole('button', { name: 'Simpan', exact: true }),
    );
    let submissions = 0;
    let release: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/v1/employees', async (route) => {
      submissions++;
      await pending;
      await route.continue();
    });
    await page.keyboard.press('Enter');
    await expect(
      form.getByRole('button', { name: 'Menyimpan…' }),
    ).toBeDisabled();
    await page.keyboard.press('Enter');
    await expect.poll(() => submissions).toBe(1);
    release();
    const credentials = page.getByRole('dialog', {
      name: 'Kredensial karyawan',
    });
    await expect(credentials).toBeVisible();
    expect(submissions).toBe(1);
    await page.keyboard.press('Escape');
    await expect(credentials).toBeVisible();
    await tabTo(page, credentials.getByRole('button', { name: 'Selesai' }));
    await page.keyboard.press('Enter');
    await expect(credentials).toHaveCount(0);
    await expect(opener).toBeFocused();
    const search = page.getByLabel('Cari', { exact: true });
    await tabTo(page, search);
    await page.keyboard.type(email);
    await page.keyboard.press('Enter');
    const row = page.getByRole('row').filter({ hasText: email });
    const more = row.locator('summary');
    await expect(more).toBeVisible();
    await tabTo(page, more);
    for (const key of ['Enter', 'Space']) {
      await page.keyboard.press(key);
      await expect(row.locator('details')).toHaveAttribute('open', '');
      await page.keyboard.press('Escape');
      await expect(row.locator('details')).not.toHaveAttribute('open');
      await expect(more).toBeFocused();
    }
    await tabTo(page, monitoring, 'Shift+Tab');
    await page.keyboard.press('Enter');
    const tabs = page.getByRole('navigation', { name: 'Tampilan monitoring' });
    const history = tabs.getByRole('link', { name: 'Riwayat', exact: true });
    await tabTo(page, history);
    await page.keyboard.press('Enter');
    await expect(history).toHaveAttribute('aria-current', 'page');
    const today = tabs.getByRole('link', { name: 'Hari ini', exact: true });
    await tabTo(page, today, 'Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(today).toHaveAttribute('aria-current', 'page');
    await tabTo(page, history);
    await page.keyboard.press('Enter');
    const historySearch = page.getByLabel('Cari', { exact: true });
    await tabTo(page, historySearch);
    await page.keyboard.type('EMP-000002');
    await tabTo(
      page,
      page.getByRole('button', { name: 'Terapkan', exact: true }),
    );
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/q=EMP-000002/);
    const detailButton = page
      .getByRole('button', { name: 'Detail', exact: true })
      .first();
    await tabTo(page, detailButton);
    await page.keyboard.press('Enter');
    const detail = page.getByRole('dialog', { name: 'Detail absensi' });
    const photoButton = detail.getByRole('button', {
      name: 'Foto masuk',
      exact: true,
    });
    await tabTo(page, photoButton);
    await page.keyboard.press('Enter');
    const photo = page.getByRole('dialog', { name: 'Foto masuk', exact: true });
    await expect(photo).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(photo).toHaveCount(0);
    await expect(detail).toBeVisible();
    await expect(photoButton).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(detail).toHaveCount(0);
    await expect(detailButton).toBeFocused();
    const directory = nav.getByRole('link', {
      name: 'Data Karyawan',
      exact: true,
    });
    await tabTo(page, directory, 'Shift+Tab');
    await page.keyboard.press('Enter');
    const pagination = page.getByRole('navigation', {
      name: 'Halaman karyawan',
    });
    const secondPage = pagination.getByRole('button', {
      name: 'Halaman 2',
      exact: true,
    });
    await tabTo(page, secondPage);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/halaman=2/);
    await expect(
      pagination.getByRole('button', { name: 'Halaman 2', exact: true }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(
      pagination.getByRole('button', { name: 'Halaman 2', exact: true }),
    ).toHaveCSS('background-color', 'rgb(24, 24, 27)');
  } finally {
    removeUxEmployee(email);
  }
});
