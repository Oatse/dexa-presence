import {
  test,
  expect,
  prepareSeed,
  restoreSeed,
  resetAttendance,
  baseURL,
  employeePassword,
  hrPassword,
} from './support.js';

test.beforeEach(() => {
  prepareSeed();
  resetAttendance();
});
test.afterEach(restoreSeed);

test('HR filters today and reviews a submitted record and photo in history', async ({
  browser,
}) => {
  const employeeContext = await browser.newContext({ baseURL });
  const hrContext = await browser.newContext({
    baseURL,
    viewport: { width: 1280, height: 900 },
  });
  try {
    const employee = await employeeContext.newPage();
    await employee.goto('/beranda');
    await employee.getByLabel('NIK atau email').fill('budi@example.com');
    await employee
      .getByLabel('Kata sandi', { exact: true })
      .fill(employeePassword);
    await employee.getByRole('button', { name: 'Masuk', exact: true }).click();
    await employee.getByRole('button', { name: 'Absen Masuk' }).click();
    const capture = employee.getByRole('dialog', { name: 'Absen Masuk' });
    await expect(capture.getByLabel('Pratinjau kamera')).toBeVisible();
    await expect(
      capture.getByText('Lokasi ±20 m', { exact: true }),
    ).toBeVisible();
    await capture.getByRole('button', { name: 'Ambil foto' }).click();
    // After capture the same dialog is renamed "Periksa foto".
    const review = employee.getByRole('dialog', { name: 'Periksa foto' });
    await review.getByRole('button', { name: 'Kirim' }).click();
    await expect(review).toHaveCount(0);
    await expect(
      employee
        .getByRole('region', { name: 'Absensi hari ini' })
        .getByText('Sedang Bekerja'),
    ).toBeVisible();

    const hr = await hrContext.newPage();
    await hr.goto('/monitoring');
    await hr.getByLabel('NIK atau email').fill('hr@example.com');
    await hr.getByLabel('Kata sandi', { exact: true }).fill(hrPassword);
    await hr.getByRole('button', { name: 'Masuk', exact: true }).click();
    const summary = hr.getByRole('region', { name: 'Ringkasan absensi' });
    await expect(
      summary.getByRole('button', { name: /^Total karyawan \d+$/ }),
    ).toBeVisible();
    await summary.getByRole('button', { name: /^Sedang Bekerja \d+$/ }).click();
    await expect(hr).toHaveURL(/status=SEDANG_BEKERJA/);
    await hr.getByLabel('Cari', { exact: true }).fill('EMP-000002');
    await hr.getByRole('button', { name: 'Terapkan' }).click();
    await expect(
      hr
        .getByRole('row')
        .filter({ hasText: 'EMP-000002' })
        .getByText('Sedang Bekerja'),
    ).toBeVisible();

    await hr
      .getByRole('main')
      .getByRole('link', { name: 'Riwayat', exact: true })
      .click();
    await expect(hr).toHaveURL(/tab=riwayat/);
    await hr.getByLabel('Cari', { exact: true }).fill('EMP-000002');
    await hr.getByRole('button', { name: 'Terapkan' }).click();
    const row = hr.getByRole('row').filter({ hasText: 'EMP-000002' });
    await row.getByRole('button', { name: 'Detail', exact: true }).click();
    const detail = hr.getByRole('dialog', { name: 'Detail absensi' });
    await expect(detail.getByText(/EMP-000002/)).toBeVisible();
    await expect(detail.getByText('Sedang Bekerja')).toBeVisible();
    await detail.getByRole('button', { name: 'Foto masuk' }).click();
    const viewer = hr.getByRole('dialog', { name: 'Foto masuk' });
    const image = viewer.getByRole('img', { name: 'Foto masuk' });
    await expect(image).toBeVisible();
    await expect
      .poll(() =>
        image.evaluate(
          (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
        ),
      )
      .toBe(true);
    await viewer.getByRole('button', { name: 'Tutup foto' }).click();
    await expect(detail).toBeVisible();
    await detail.getByRole('button', { name: 'Tutup detail' }).click();
    await expect(detail).toHaveCount(0);
  } finally {
    await employeeContext.close();
    await hrContext.close();
  }
});
