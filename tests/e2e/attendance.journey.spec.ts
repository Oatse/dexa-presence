import {
  test,
  prepareSeed,
  restoreSeed,
  resetAttendance,
  photoCount,
  expect,
  baseURL,
  employeePassword,
  hrPassword,
} from './support.js';

test.beforeEach(() => {
  prepareSeed();
  resetAttendance();
});
test.afterEach(restoreSeed);

test('employee checks in and out from Beranda with a camera photo on mobile', async ({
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
    await expect(
      card.getByRole('button', { name: 'Absen Pulang' }),
    ).toBeDisabled();
    await expect(card.getByText('Absen masuk dulu')).toBeVisible();
    await card.getByRole('button', { name: 'Absen Masuk' }).click();

    const dialog = page.getByRole('dialog', { name: 'Absen Masuk' });
    await expect(dialog.getByLabel('Pratinjau kamera')).toBeVisible();
    await expect(
      dialog.getByText('Lokasi ±20 m', { exact: true }),
    ).toBeVisible();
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
    await expect(
      card.getByRole('button', { name: 'Absen Masuk' }),
    ).toBeDisabled();
    await expect(
      card.getByRole('button', { name: 'Absen Pulang' }),
    ).toBeEnabled();
    expect(photoCount()).toBe(1);
    const employeeTime = await card.getByText(/^\d\d:\d\d WIB$/).innerText();
    const hrContext = await browser.newContext({
      baseURL,
      viewport: { width: 1280, height: 900 },
    });
    try {
      const hr = await hrContext.newPage();
      await hr.goto('/monitoring');
      await hr.getByLabel('NIK atau email').fill('hr@example.com');
      await hr.getByLabel('Kata sandi', { exact: true }).fill(hrPassword);
      await hr.getByRole('button', { name: 'Masuk', exact: true }).click();
      await expect(
        hr.getByRole('heading', { name: 'Monitoring', exact: true }),
      ).toBeVisible();
      const employeeRow = hr.getByRole('row').filter({ hasText: 'EMP-000002' });
      await expect(employeeRow.getByText('Sedang Bekerja')).toBeVisible();
      await expect(
        employeeRow.getByText(employeeTime, { exact: true }),
      ).toBeVisible();
      await employeeRow.getByRole('button', { name: 'Foto masuk' }).click();
      const viewer = hr.getByRole('dialog', { name: 'Foto absensi' });
      const image = viewer.getByRole('img');
      await expect(image).toBeVisible();
      await expect
        .poll(() =>
          image.evaluate(
            (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
          ),
        )
        .toBe(true);
      // The stamp shows the server time with seconds, e.g. 08.05.12 WIB.
      await expect(viewer.locator('figcaption')).toContainText(
        'ABSEN MASUK | Budi Santoso (EMP-000002)',
      );
      await expect(viewer.locator('figcaption')).toContainText(
        `${employeeTime.slice(0, 5).replace(':', '.')}.`,
      );
      await viewer.getByRole('button', { name: 'Tutup foto' }).click();
      await expect(viewer).toHaveCount(0);
      await hr.setViewportSize({ width: 390, height: 844 });
      const employeeCard = hr
        .getByRole('article')
        .filter({ hasText: 'EMP-000002' });
      await expect(
        employeeCard.getByText(employeeTime, { exact: true }),
      ).toBeVisible();
    } finally {
      await hrContext.close();
    }

    await card.getByRole('button', { name: 'Absen Pulang' }).click();
    const checkoutDialog = page.getByRole('dialog', { name: 'Absen Pulang' });
    await expect(
      checkoutDialog.getByText('Lokasi ±20 m', { exact: true }),
    ).toBeVisible();
    await checkoutDialog.getByRole('button', { name: 'Ambil foto' }).click();
    await page.getByRole('button', { name: 'Kirim' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(
      page.getByText(/^Absen pulang tercatat pukul \d\d:\d\d WIB\.$/),
    ).toBeVisible();
    await expect(card.getByText('Selesai', { exact: true })).toBeVisible();
    await expect(card.getByText(/^\d\d:\d\d WIB$/)).toHaveCount(2);
    await expect(
      card.getByText(employeeTime, { exact: true }).first(),
    ).toBeVisible();
    await expect(card.getByRole('button', { name: /Absen/ })).toHaveCount(2);
    await expect(
      card.getByRole('button', { name: 'Absen Masuk' }),
    ).toBeDisabled();
    await expect(
      card.getByRole('button', { name: 'Absen Pulang' }),
    ).toBeDisabled();
    await expect(card.getByText('Absensi hari ini selesai.')).toBeVisible();
    await expect(card.getByText(/^\d+ j \d+ m$/)).toBeVisible();
    expect(photoCount()).toBe(2);
  } finally {
    await context.close();
  }
});
