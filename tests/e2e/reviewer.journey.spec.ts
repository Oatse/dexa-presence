import { randomUUID } from 'node:crypto';
import {
  test,
  expect,
  baseURL,
  hrPassword,
  prepareSeed,
  restoreSeed,
  removeUxEmployee,
} from './support.js';
import { audit, photos, signIn } from './ux-support.js';

test.beforeEach(prepareSeed);
test.afterEach(restoreSeed);

for (const viewport of [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`reviewer completes the HR-created account journey at ${viewport.width}px`, async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const hr = await browser.newContext({ baseURL, viewport });
    const employee = await browser.newContext({ baseURL, viewport });
    const email = `ux-${randomUUID()}@example.com`;
    const name = 'Karyawan UX';
    try {
      const admin = await hr.newPage();
      await admin.goto('/karyawan');
      await expect(
        admin.getByRole('heading', { name: 'Selamat datang' }),
      ).toBeVisible();
      await audit(admin, 'masuk');
      await signIn(admin, 'hr@example.com', hrPassword);
      await admin.getByLabel('Cari', { exact: true }).fill('budi@example.com');
      await admin
        .getByRole('button', { name: 'Terapkan', exact: true })
        .click();
      await expect(
        admin
          .getByRole(viewport.width < 768 ? 'article' : 'row')
          .filter({ hasText: 'budi@example.com' })
          .getByText('Budi Santoso', { exact: true }),
      ).toBeVisible();
      await audit(admin, 'karyawan');
      await admin.getByRole('button', { name: 'Tambah karyawan' }).click();
      const form = admin.getByRole('dialog', { name: 'Tambah karyawan' });
      await form.getByLabel('Nama lengkap').fill(name);
      await form.getByLabel('Email kerja').fill(email);
      await form.getByLabel('Departemen').selectOption({ index: 1 });
      await form.getByLabel('Jabatan').fill('Engineer');
      await form.getByLabel('Tanggal bergabung').fill('2026-01-01');
      await audit(admin, 'karyawan-tambah');
      await form.getByRole('button', { name: 'Simpan', exact: true }).click();
      const credentials = admin.getByRole('dialog', {
        name: 'Kredensial karyawan',
      });
      await expect(credentials).toBeVisible();
      const temporary = await credentials
        .getByLabel('Kata sandi sementara', { exact: true })
        .innerText();
      const nik = await credentials
        .locator('dd')
        .filter({ hasText: /^EMP-/ })
        .innerText();
      // Exclude the one-time password from screenshots.
      await credentials
        .getByLabel('Kata sandi sementara', { exact: true })
        .evaluate((element) => (element.style.visibility = 'hidden'));
      await audit(admin, 'karyawan-kredensial');
      await credentials.getByRole('button', { name: 'Selesai' }).click();
      const user = await employee.newPage();
      await user.goto('/beranda');
      await signIn(user, email, temporary);
      await expect(user).toHaveURL(/\/ganti-password$/);
      await audit(user, 'ganti-password');
      for (const blocked of [
        '/beranda',
        '/riwayat',
        '/karyawan',
        '/monitoring',
      ]) {
        await user.goto(blocked);
        await expect(user).toHaveURL(/\/ganti-password$/);
        await expect(user.getByRole('navigation')).toHaveCount(0);
        await expect(
          user.getByRole('button', { name: 'Keluar', exact: true }),
        ).toBeVisible();
      }
      await user.getByRole('link', { name: 'Profil', exact: true }).click();
      await expect(
        user.getByRole('heading', { name: 'Profil & Keamanan' }),
      ).toBeVisible();
      await expect(user.getByRole('navigation').getByRole('link')).toHaveCount(
        1,
      );
      await audit(user, 'profil-wajib-ganti');
      await user.goto('/ganti-password');
      await user
        .getByLabel('Kata sandi saat ini', { exact: true })
        .fill(temporary);
      const password = `UX-${randomUUID()}!`;
      await user.getByLabel('Kata sandi baru', { exact: true }).fill(password);
      await user
        .getByLabel('Konfirmasi kata sandi baru', { exact: true })
        .fill(password);
      await user
        .getByRole('button', { name: 'Ubah kata sandi', exact: true })
        .click();
      await expect(user).toHaveURL(/\/beranda$/);
      const card = user.getByRole('region', { name: 'Absensi hari ini' });
      await expect(card.getByText('Belum Absen')).toBeVisible();
      await audit(user, 'beranda');
      for (const action of ['Absen Masuk', 'Absen Pulang']) {
        await expect(card.getByRole('button', { name: action })).toBeEnabled();
        await expect(
          card.getByRole('button', {
            name: action === 'Absen Masuk' ? 'Absen Pulang' : 'Absen Masuk',
          }),
        ).toBeDisabled();
        await card.getByRole('button', { name: action }).click();
        const camera = user.getByRole('dialog', { name: action });
        await expect(
          camera.getByRole('button', { name: 'Ambil foto' }),
        ).toBeEnabled();
        await audit(user, `kamera-${action.replace(' ', '-')}`);
        await camera.getByRole('button', { name: 'Ambil foto' }).click();
        const review = user.getByRole('dialog', { name: 'Periksa foto' });
        await audit(user, `periksa-${action.replace(' ', '-')}`);
        await review.getByRole('button', { name: 'Kirim' }).click();
        await expect(review).toHaveCount(0);
        await expect(
          card.getByText(
            action === 'Absen Masuk' ? 'Sedang Bekerja' : 'Selesai',
            { exact: true },
          ),
        ).toBeVisible();
      }
      await expect(
        card.getByRole('button', { name: 'Absen Masuk' }),
      ).toBeDisabled();
      await expect(
        card.getByRole('button', { name: 'Absen Pulang' }),
      ).toBeDisabled();
      await expect(card.getByText('Durasi', { exact: true })).toBeVisible();
      await expect(card.locator('dd').last()).toHaveText(/\d+ j \d+ m/);
      await audit(user, 'beranda-selesai');
      await user.getByRole('link', { name: 'Riwayat', exact: true }).click();
      const personal = user
        .getByRole(viewport.width < 768 ? 'article' : 'row')
        .filter({ hasText: 'Selesai' });
      await expect(personal).toHaveCount(1);
      await audit(user, 'riwayat');
      await photos(user, personal, 'riwayat');
      await user.getByRole('link', { name: 'Profil', exact: true }).click();
      await expect(
        user.getByRole('heading', { name: 'Profil & Keamanan' }),
      ).toBeVisible();
      await audit(user, 'profil');
      await admin
        .getByRole('link', { name: 'Monitoring', exact: true })
        .click();
      await expect(
        admin.getByRole('heading', { name: 'Monitoring', exact: true }),
      ).toBeVisible();
      await admin.getByLabel('Cari', { exact: true }).fill(nik);
      await admin.getByRole('button', { name: 'Terapkan' }).click();
      const summary = admin.getByRole('region', { name: 'Ringkasan absensi' });
      await expect(
        summary.getByRole('button', { name: 'Total karyawan 1', exact: true }),
      ).toBeVisible();
      await expect(
        summary.getByRole('button', { name: 'Selesai 1', exact: true }),
      ).toBeVisible();
      const row = () =>
        admin
          .getByRole(viewport.width < 768 ? 'article' : 'row')
          .filter({ hasText: nik });
      await expect(row().getByText('Selesai', { exact: true })).toBeVisible();
      await audit(admin, 'monitoring-hari-ini');
      await admin
        .getByRole('navigation', { name: 'Tampilan monitoring' })
        .getByRole('link', { name: 'Riwayat', exact: true })
        .click();
      await expect(admin).toHaveURL(/tab=riwayat/);
      await expect(admin.getByLabel('Dari', { exact: true })).toHaveValue(
        /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
      );
      await admin.getByLabel('Cari', { exact: true }).fill(nik);
      await admin.getByRole('button', { name: 'Terapkan' }).click();
      await row().getByRole('button', { name: 'Detail', exact: true }).click();
      const detail = admin.getByRole('dialog', { name: 'Detail absensi' });
      await expect(detail.getByText('Selesai', { exact: true })).toBeVisible();
      await expect(
        detail.locator('input, select, textarea, [contenteditable=true]'),
      ).toHaveCount(0);
      await audit(admin, 'monitoring-detail');
      await photos(admin, detail, 'monitoring-detail');
      await expect(detail).toBeVisible();
      await detail.getByRole('button', { name: 'Tutup detail' }).click();
      await audit(admin, 'monitoring-riwayat');
      await admin
        .getByRole('link', { name: 'Data Karyawan', exact: true })
        .click();
      await expect(
        admin.getByRole('heading', { name: 'Data Karyawan', exact: true }),
      ).toBeVisible();
      await admin.getByLabel('Cari', { exact: true }).fill(email);
      await admin
        .getByRole('button', { name: 'Terapkan', exact: true })
        .click();
      const directory = admin
        .getByRole(viewport.width < 768 ? 'article' : 'row')
        .filter({ hasText: nik });
      await directory
        .getByRole('button', { name: 'Ubah', exact: true })
        .click();
      const edit = admin.getByRole('dialog', { name: 'Ubah karyawan' });
      await audit(admin, 'karyawan-ubah');
      await edit.getByRole('button', { name: 'Batal' }).click();
      await directory.getByText('Lainnya', { exact: true }).click();
      await directory
        .getByRole('button', { name: 'Reset kata sandi', exact: true })
        .click();
      const reset = admin.getByRole('dialog', {
        name: `Reset kata sandi ${name}?`,
      });
      await audit(admin, 'karyawan-reset');
      await reset.getByRole('button', { name: 'Batal' }).click();
      await directory.getByText('Lainnya', { exact: true }).click();
      await directory
        .getByRole('button', { name: 'Nonaktifkan', exact: true })
        .click();
      const confirm = admin.getByRole('dialog', {
        name: `Nonaktifkan ${name}?`,
      });
      await audit(admin, 'karyawan-nonaktifkan');
      await confirm
        .getByRole('button', { name: 'Nonaktifkan', exact: true })
        .click();
      await expect(confirm).toHaveCount(0);
      await user.reload();
      await expect(user).toHaveURL(/\/masuk\?tujuan=/);
      await admin
        .getByRole('link', { name: 'Monitoring', exact: true })
        .click();
      await expect(
        admin.getByRole('heading', { name: 'Monitoring', exact: true }),
      ).toBeVisible();
      await admin
        .getByRole('navigation', { name: 'Tampilan monitoring' })
        .getByRole('link', { name: 'Riwayat', exact: true })
        .click();
      await expect(admin).toHaveURL(/tab=riwayat/);
      await expect(admin.getByLabel('Dari', { exact: true })).toHaveValue(
        /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
      );
      await admin.getByLabel('Cari', { exact: true }).fill(nik);
      await admin.getByRole('button', { name: 'Terapkan' }).click();
      await expect(row().getByText('Nonaktif', { exact: true })).toBeVisible();
      await audit(admin, 'monitoring-nonaktif');
    } finally {
      try {
        await Promise.all([hr.close(), employee.close()]);
      } finally {
        removeUxEmployee(email);
      }
    }
  });
}
