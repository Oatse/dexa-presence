import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import {
  test,
  prepareSeed,
  restoreSeed,
  expect,
  baseURL,
  hrPassword,
} from './support.js';

test.beforeEach(prepareSeed);
test.afterEach(restoreSeed);

async function signIn(page: Page, identifier: string, password: string) {
  await page.getByLabel('NIK atau email').fill(identifier);
  await page.getByLabel('Kata sandi', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
}

test('HR sorts the directory by descending employee name through the URL', async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1440, height: 900 },
  });
  try {
    const page = await context.newPage();
    await page.goto('/karyawan');
    await signIn(page, 'hr@example.com', hrPassword);
    const header = page.getByRole('columnheader', {
      name: 'Karyawan',
      exact: true,
    });
    await header.getByRole('button').click();
    await expect(header).toHaveAttribute('aria-sort', 'ascending');
    await header.getByRole('button').click();
    await expect(header).toHaveAttribute('aria-sort', 'descending');
    await expect(page).toHaveURL(/urut=name&arah=desc/);
    const names = await page
      .locator('table tbody th[scope="row"] span.font-medium')
      .allTextContents();
    expect(names.length).toBeGreaterThanOrEqual(2);
    expect(names[0]!.localeCompare(names[1]!, 'id')).toBeGreaterThanOrEqual(0);
  } finally {
    await context.close();
  }
});

test('HR provisions an employee, employee changes the temporary password, HR resets it once and deactivation revokes the session', async ({
  browser,
}) => {
  const hr = await browser.newContext({
    baseURL,
    viewport: { width: 1440, height: 900 },
  });
  const employee = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const email = `journey-${randomUUID()}@example.com`;
  const name = 'Karyawan Journey';
  try {
    const hrPage = await hr.newPage();
    await hrPage.goto('/karyawan');
    await signIn(hrPage, 'hr@example.com', hrPassword);
    await expect(
      hrPage.getByRole('heading', { name: 'Data Karyawan', exact: true }),
    ).toBeVisible();
    await hrPage.getByRole('button', { name: 'Tambah karyawan' }).click();
    const form = hrPage.getByRole('dialog', { name: 'Tambah karyawan' });
    await form.getByLabel('Nama lengkap').fill(name);
    await form.getByLabel('Email kerja').fill(email);
    await form.getByLabel('Departemen').selectOption({ index: 1 });
    await form.getByLabel('Jabatan').fill('Engineer');
    await form.getByLabel('Tanggal bergabung').fill('2026-12-01');
    await form.getByRole('button', { name: 'Simpan', exact: true }).click();
    const credentials = hrPage.getByRole('dialog', {
      name: 'Kredensial karyawan',
    });
    await expect(credentials.getByText(email, { exact: true })).toBeVisible();
    // Keep the issued password in memory only; never attach it to test output.
    const temporaryPassword = await credentials
      .getByLabel('Kata sandi sementara', { exact: true })
      .innerText();
    await credentials.getByRole('button', { name: 'Selesai' }).click();
    await expect(credentials).toHaveCount(0);

    const employeePage = await employee.newPage();
    await employeePage.goto('/beranda');
    await signIn(employeePage, email, temporaryPassword);
    await expect(
      employeePage.getByRole('heading', {
        name: 'Ganti kata sandi',
        exact: true,
      }),
    ).toBeVisible();
    await employeePage
      .getByLabel('Kata sandi saat ini', { exact: true })
      .fill(temporaryPassword);
    const newPassword = `Journey-${randomUUID()}!`;
    await employeePage
      .getByLabel('Kata sandi baru', { exact: true })
      .fill(newPassword);
    await employeePage
      .getByLabel('Konfirmasi kata sandi baru', { exact: true })
      .fill(newPassword);
    await employeePage
      .getByRole('button', { name: 'Ubah kata sandi', exact: true })
      .click();
    await expect(
      employeePage.getByRole('heading', { name: 'Beranda', exact: true }),
    ).toBeVisible();

    await hrPage.getByLabel('Cari', { exact: true }).fill(email);
    await hrPage.getByRole('button', { name: 'Terapkan', exact: true }).click();
    const row = hrPage.getByRole('row').filter({ hasText: email });
    // boundingBox() does not wait, so wait for the searched row first.
    await expect(row.getByText('Lainnya', { exact: true })).toBeVisible();
    const editBox = await row
      .getByRole('button', { name: 'Ubah', exact: true })
      .boundingBox();
    const moreBox = await row
      .getByText('Lainnya', { exact: true })
      .boundingBox();
    expect(editBox).not.toBeNull();
    expect(moreBox).not.toBeNull();
    expect(Math.abs(editBox!.y - moreBox!.y)).toBeLessThan(2);
    await row.getByText('Lainnya', { exact: true }).click();
    await row
      .getByRole('button', { name: 'Reset kata sandi', exact: true })
      .click();
    const resetConfirm = hrPage.getByRole('dialog', {
      name: `Reset kata sandi ${name}?`,
    });
    await resetConfirm
      .getByRole('button', { name: 'Reset kata sandi', exact: true })
      .click();
    await expect(credentials).toBeVisible();
    const resetPassword = await credentials
      .getByLabel('Kata sandi sementara', { exact: true })
      .innerText();
    await hrPage.keyboard.press('Escape');
    await expect(credentials).toBeVisible();
    await credentials.getByRole('button', { name: 'Selesai' }).click();
    await expect(hrPage.getByText(resetPassword, { exact: true })).toHaveCount(
      0,
    );
    await employeePage.goto('/profil');
    await expect(employeePage).toHaveURL(/\/masuk(?:\?|$)/);
    await signIn(employeePage, email, resetPassword);
    await expect(
      employeePage.getByRole('heading', {
        name: 'Ganti kata sandi',
        exact: true,
      }),
    ).toBeVisible();
    await row.getByText('Lainnya', { exact: true }).click();
    await row.getByRole('button', { name: 'Nonaktifkan', exact: true }).click();
    const confirm = hrPage.getByRole('dialog', {
      name: `Nonaktifkan ${name}?`,
    });
    await confirm
      .getByRole('button', { name: 'Nonaktifkan', exact: true })
      .click();
    await expect(confirm).toHaveCount(0);
    await expect(
      hrPage.getByText('Tidak ada karyawan yang cocok.', { exact: true }),
    ).toBeVisible();
    await employeePage.goto('/profil');
    await expect(
      employeePage.getByRole('heading', {
        name: 'Selamat datang',
        exact: true,
      }),
    ).toBeVisible();
    await expect(employeePage).toHaveURL(/\/masuk(?:\?|$)/);
  } finally {
    await hr.close();
    await employee.close();
  }
});

test('HR selects rows and deactivates them from the floating action bar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Search keeps Budi on the page however many employees other runs added.
  await page.goto('/karyawan?q=budi%40example.com');
  await signIn(page, 'hr@example.com', hrPassword);
  const table = page.getByRole('table', { name: 'Daftar karyawan' });
  const bar = page.getByRole('region', { name: 'Aksi karyawan terpilih' });
  const budi = table.getByRole('row').filter({ hasText: 'budi@example.com' });
  await budi.getByRole('checkbox').check();
  await expect(bar).toBeInViewport();
  await expect(bar.getByText('Dipilih: 1')).toBeVisible();
  await bar.getByRole('button', { name: 'Batal' }).click();
  await expect(bar).toHaveCount(0);

  await budi.getByRole('checkbox').check();
  await bar.getByRole('button', { name: 'Nonaktifkan' }).click();
  const dialog = page.getByRole('dialog', { name: /^Nonaktifkan .+\?$/ });
  await dialog
    .getByRole('button', { name: 'Nonaktifkan', exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(budi).toHaveCount(0);
  await expect(bar).toHaveCount(0);
});
