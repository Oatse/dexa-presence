import {
  test,
  prepareSeed,
  restoreSeed,
  resetAttendance,
  photoCount,
  expect,
  baseURL,
  employeePassword,
} from './support.js';

test.beforeEach(() => {
  prepareSeed();
  resetAttendance();
});
test.afterEach(restoreSeed);

test('employee checks in from Beranda with a camera photo on mobile', async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    await page.goto('/beranda');
    await page.getByLabel('NIK atau email').fill('budi@example.com');
    await page.getByLabel('Kata sandi', { exact: true }).fill(employeePassword);
    await page.getByRole('button', { name: 'Masuk', exact: true }).click();

    const card = page.getByRole('region', { name: 'Absensi hari ini' });
    await expect(card.getByText('Belum Absen')).toBeVisible();
    await card.getByRole('button', { name: 'Absen Masuk' }).click();

    const dialog = page.getByRole('dialog', { name: 'Absen Masuk' });
    await expect(dialog.getByLabel('Pratinjau kamera')).toBeVisible();
    await dialog.getByRole('button', { name: 'Ambil foto' }).click();
    await expect(
      page.getByRole('img', { name: 'Foto yang akan dikirim' }),
    ).toBeVisible();
    // Capture released the camera.
    expect(
      await page
        .getByLabel('Pratinjau kamera')
        .evaluate((video: HTMLVideoElement) => video.srcObject),
    ).toBeNull();
    await page.getByRole('button', { name: 'Kirim' }).click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(
      page.getByText(/^Absen masuk tercatat pukul \d\d:\d\d WIB\.$/),
    ).toBeVisible();
    await expect(card.getByText('Sedang Bekerja')).toBeVisible();
    await expect(card.getByText(/^\d\d:\d\d WIB$/)).toBeVisible();
    await expect(card.getByRole('button', { name: 'Absen Masuk' })).toHaveCount(
      0,
    );
    expect(photoCount()).toBe(1);
  } finally {
    await context.close();
  }
});
