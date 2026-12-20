import type { BrowserContext, Page } from '@playwright/test';
import {
  test,
  prepareSeed,
  restoreSeed,
  resetAttendance,
  expect,
  baseURL,
  employeePassword,
  hrPassword,
} from './support.js';

// Synthetic points; neither is a real employee location.
const checkInPoint = { latitude: -6.255011, longitude: 106.799087 };
const checkOutPoint = { latitude: -6.2, longitude: 106.816666 };
// 1x1 transparent PNG so map tests never reach the public tile servers.
const tile = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

test.beforeEach(() => {
  prepareSeed();
  resetAttendance();
});
test.afterEach(restoreSeed);

async function signIn(
  page: Page,
  path: string,
  email: string,
  password: string,
) {
  await page.goto(path);
  await page.getByLabel('NIK atau email').fill(email);
  await page.getByLabel('Kata sandi', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
}
async function attend(page: Page, action: 'Absen Masuk' | 'Absen Pulang') {
  await page
    .getByRole('region', { name: 'Absensi hari ini' })
    .getByRole('button', { name: action })
    .click();
  const camera = page.getByRole('dialog', { name: action });
  await expect(camera.getByLabel('Pratinjau kamera')).toBeVisible();
  const review = page.getByRole('dialog', { name: 'Periksa foto' });
  return { camera, review };
}
function countTiles(context: BrowserContext) {
  const requests: string[] = [];
  void context.route('https://tile.openstreetmap.org/**', (route) => {
    requests.push(route.request().url());
    return route.fulfill({ contentType: 'image/png', body: tile });
  });
  return requests;
}

test('stamps device locations on capture, history and the HR detail map', async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1280, height: 900 },
    geolocation: { ...checkInPoint, accuracy: 12 },
  });
  const hrContext = await browser.newContext({
    baseURL,
    viewport: { width: 1280, height: 900 },
  });
  try {
    const tiles = countTiles(context);
    const page = await context.newPage();
    await signIn(page, '/beranda', 'budi@example.com', employeePassword);

    const checkIn = await attend(page, 'Absen Masuk');
    await expect(checkIn.camera.getByText('Lokasi ±12 m')).toBeVisible();
    await checkIn.camera.getByRole('button', { name: 'Ambil foto' }).click();
    await expect(checkIn.review).toContainText(
      'ABSEN MASUK | Budi Santoso (EMP-000002)',
    );
    await expect(checkIn.review).toContainText(
      'Lat -6.255011 Long 106.799087 ±12 m',
    );
    await expect(checkIn.review).toContainText('Pratinjau · waktu perangkat');
    await checkIn.review.getByRole('button', { name: 'Kirim' }).click();
    await expect(checkIn.review).toHaveCount(0);

    await context.setGeolocation({ ...checkOutPoint, accuracy: 20 });
    const checkOut = await attend(page, 'Absen Pulang');
    await expect(checkOut.camera.getByText('Lokasi ±20 m')).toBeVisible();
    await checkOut.camera.getByRole('button', { name: 'Ambil foto' }).click();
    await expect(checkOut.review).toContainText(
      'Lat -6.200000 Long 106.816666 ±20 m',
    );
    await checkOut.review.getByRole('button', { name: 'Kirim' }).click();
    await expect(checkOut.review).toHaveCount(0);

    await page.getByRole('link', { name: 'Riwayat' }).click();
    await page
      .getByRole('table')
      .getByRole('button', { name: 'Foto masuk' })
      .click();
    const viewer = page.getByRole('dialog', { name: 'Foto masuk' });
    const caption = viewer.locator('figcaption');
    await expect(caption).toContainText(
      'ABSEN MASUK | Budi Santoso (EMP-000002)',
    );
    await expect(caption).toContainText('Lat -6.255011 Long 106.799087 ±12 m');
    await expect(
      viewer.getByRole('link', { name: /Buka di OpenStreetMap/ }),
    ).toHaveAttribute(
      'href',
      'https://www.openstreetmap.org/?mlat=-6.255011&mlon=106.799087#map=17/-6.255011/106.799087',
    );
    expect(tiles).toHaveLength(0);
    await viewer.getByRole('button', { name: 'Lihat di peta' }).click();
    await expect(
      viewer.getByRole('region', { name: 'Peta lokasi absensi' }),
    ).toBeVisible();
    await expect.poll(() => tiles.length).toBeGreaterThan(0);
    await expect(viewer.getByText('OpenStreetMap contributors')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);

    const hrTiles = countTiles(hrContext);
    const hr = await hrContext.newPage();
    await signIn(hr, '/monitoring?tab=riwayat', 'hr@example.com', hrPassword);
    await hr.getByLabel('Cari', { exact: true }).fill('EMP-000002');
    await hr.getByRole('button', { name: 'Terapkan' }).click();
    await hr
      .getByRole('row')
      .filter({ hasText: 'EMP-000002' })
      .getByRole('button', { name: 'Detail', exact: true })
      .click();
    const detail = hr.getByRole('dialog', { name: 'Detail absensi' });
    const location = detail.getByRole('region', { name: 'Lokasi' });
    await expect(location).toContainText(
      'MasukLat -6.255011 Long 106.799087 ±12 m',
    );
    await expect(location).toContainText(
      'PulangLat -6.200000 Long 106.816666 ±20 m',
    );
    expect(hrTiles).toHaveLength(0);
    await location.getByRole('button', { name: 'Lihat di peta' }).click();
    const map = location.getByRole('region', { name: 'Peta lokasi absensi' });
    await expect(map).toBeVisible();
    await expect(map.getByText('Masuk', { exact: true })).toBeVisible();
    await expect(map.getByText('Pulang', { exact: true })).toBeVisible();
    await expect.poll(() => hrTiles.length).toBeGreaterThan(0);
  } finally {
    await context.close();
    await hrContext.close();
  }
});

test('blocks submission when location permission is denied', async ({
  browser,
}) => {
  // Remove the default grant so Chromium denies the request.
  const context = await browser.newContext({ baseURL });
  await context.clearPermissions();
  try {
    const page = await context.newPage();
    await signIn(page, '/beranda', 'budi@example.com', employeePassword);
    const checkIn = await attend(page, 'Absen Masuk');
    await expect(
      checkIn.camera.getByText(
        'Akses lokasi ditolak. Izinkan lokasi di pengaturan browser untuk absen.',
      ),
    ).toBeVisible();
    await checkIn.camera.getByRole('button', { name: 'Ambil foto' }).click();
    await expect(checkIn.review).toContainText('Lokasi tidak tersedia');
    await expect(
      checkIn.review.getByRole('button', { name: 'Kirim' }),
    ).toBeDisabled();
    await expect(
      checkIn.review.getByRole('button', { name: 'Coba lagi', exact: true }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});
