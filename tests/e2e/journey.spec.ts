import type { Page } from '@playwright/test';
import {
  test,
  prepareSeed,
  restoreSeed,
  expect,
  baseURL,
  hrPassword,
  employeePassword,
} from './support.js';

test.beforeEach(prepareSeed);
test.afterEach(restoreSeed);

async function signIn(page: Page, identifier: string, password: string) {
  await expect(
    page.getByRole('heading', { name: 'Selamat datang' }),
  ).toBeVisible();
  await page.getByLabel('NIK atau email').fill(identifier);
  await page.getByLabel('Kata sandi', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
}

test('HR desktop and employee mobile keep independent sessions through the full journey', async ({
  browser,
}) => {
  test.info().annotations.push({
    type: 'expected-network-errors',
    description: 'Deliberate invalid-password login returns 401.',
  });
  const hr = await browser.newContext({
    baseURL,
    viewport: { width: 1280, height: 800 },
  });
  const employee = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const hrPage = await hr.newPage();
    const employeePage = await employee.newPage();
    await hrPage.goto('/karyawan');
    await expect(
      hrPage.getByRole('heading', { name: 'Selamat datang' }),
    ).toBeVisible();
    await expect(hrPage).toHaveURL(`${baseURL}/masuk?tujuan=%2Fkaryawan`);
    await employeePage.goto('/profil');
    await expect(
      employeePage.getByRole('heading', { name: 'Selamat datang' }),
    ).toBeVisible();
    await expect(employeePage).toHaveURL(`${baseURL}/masuk?tujuan=%2Fprofil`);

    await signIn(hrPage, 'hr@example.com', hrPassword);
    await expect(
      hrPage.getByRole('heading', { name: 'Data Karyawan', exact: true }),
    ).toBeVisible();
    const hrNav = hrPage.getByRole('navigation', { name: 'Navigasi utama' });
    await expect(hrNav.getByRole('link')).toHaveText([
      'Beranda',
      'Riwayat',
      'Data Karyawan',
      'Monitoring',
      'Profil',
    ]);
    await expect(
      hrNav.getByRole('link', { name: 'Data Karyawan' }),
    ).toHaveAttribute('aria-current', 'page');

    await signIn(employeePage, 'budi@example.com', 'DefinitelyWrong123!');
    await expect(
      employeePage.getByText('NIK/email atau kata sandi salah.', {
        exact: true,
      }),
    ).toBeVisible();
    await signIn(employeePage, 'budi@example.com', employeePassword);
    await expect(
      employeePage.getByRole('heading', { name: 'Profil & Keamanan' }),
    ).toBeVisible();
    const employeeNav = employeePage.getByRole('navigation', {
      name: 'Navigasi utama',
    });
    await expect(employeeNav.getByRole('link')).toHaveText([
      'Beranda',
      'Riwayat',
      'Profil',
    ]);
    await employeePage.goto('/karyawan');
    await expect(
      employeePage.getByRole('heading', { name: 'Beranda', exact: true }),
    ).toBeVisible();
    await expect(employeePage).toHaveURL(`${baseURL}/beranda`);
    await expect(
      hrPage.getByRole('heading', { name: 'Data Karyawan', exact: true }),
    ).toBeVisible();

    await employeeNav
      .getByRole('link', { name: 'Profil', exact: true })
      .click();
    await expect(
      employeePage.getByRole('heading', { name: 'Profil & Keamanan' }),
    ).toBeVisible();
    await employeePage
      .getByRole('button', { name: 'Keluar', exact: true })
      .click();
    await expect(
      employeePage.getByRole('heading', { name: 'Selamat datang' }),
    ).toBeVisible();
    await expect(employeePage).toHaveURL(`${baseURL}/masuk`);
    await hrNav.getByRole('link', { name: 'Profil', exact: true }).click();
    await expect(
      hrPage.getByRole('heading', { name: 'Profil & Keamanan' }),
    ).toBeVisible();
    await hrPage.getByRole('button', { name: 'Keluar', exact: true }).click();
    await expect(
      hrPage.getByRole('heading', { name: 'Selamat datang' }),
    ).toBeVisible();
    await expect(hrPage).toHaveURL(`${baseURL}/masuk`);
  } finally {
    await hr.close();
    await employee.close();
  }
});
