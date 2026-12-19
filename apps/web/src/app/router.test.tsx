import type { AuthResponse } from '@dexa/contracts';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { Providers } from './providers';
import { AppRoutes } from './router';
import { meKey, queryClient } from '../lib/api';

const actor: AuthResponse = {
  employeeId: 'synthetic-id',
  nik: 'EMP-000001',
  fullName: 'Pengguna Uji',
  role: 'EMPLOYEE',
  mustChangePassword: false,
  csrfToken: 'synthetic-csrf',
};
function Location() {
  return <output aria-label="Lokasi">{useLocation().pathname}</output>;
}
function mount(path: string, session: AuthResponse | null = actor) {
  queryClient.setQueryData(meKey, session);
  queryClient.setQueryData(['attendance', 'history', 'dashboard'], {
    data: [],
    meta: { page: 1, limit: 100, total: 0, totalPages: 0 },
    range: { from: '2026-11-19', to: '2026-12-18' },
  });
  render(
    <Providers>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
        <Location />
      </MemoryRouter>
    </Providers>,
  );
}
function problem(code: string, status = 401, retryAfter?: string) {
  return new Response(JSON.stringify({ code, requestId: 'request-test' }), {
    status,
    headers: retryAfter ? { 'Retry-After': retryAfter } : {},
  });
}

describe('auth journeys', () => {
  it.each([
    ['INVALID_CREDENTIALS', 401, undefined, 'NIK/email atau kata sandi salah.'],
    [
      'RATE_LIMITED',
      429,
      '121',
      'Terlalu banyak percobaan. Coba lagi dalam 3 menit.',
    ],
  ] as const)(
    'login translates %s',
    async (code, status, retryAfter, message) => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(problem(code, status, retryAfter)),
      );
      mount('/masuk', null);
      const user = userEvent.setup();
      await user.type(
        screen.getByLabelText('NIK atau email'),
        'demo@example.com',
      );
      await user.type(
        screen.getByLabelText('Kata sandi', { exact: true }),
        'wrong-password',
      );
      await user.click(screen.getByRole('button', { name: 'Masuk' }));
      expect(await screen.findByText(message)).toBeTruthy();
    },
  );
  it.each([
    '/masuk',
    '/beranda',
    '/karyawan',
    '/monitoring',
    '/riwayat',
    '/',
    '/unknown',
  ])('forces password change from %s', async (path) => {
    mount(path, { ...actor, mustChangePassword: true });
    expect(
      await screen.findByRole('heading', { name: 'Ganti kata sandi' }),
    ).toBeTruthy();
    expect(screen.getByLabelText('Lokasi').textContent).toBe('/ganti-password');
  });
  it('allows only profile navigation while a password change is required', async () => {
    mount('/profil', { ...actor, mustChangePassword: true });
    expect(
      await screen.findByRole('heading', { name: 'Profil & Keamanan' }),
    ).toBeTruthy();
    expect(screen.getByText(actor.fullName, { selector: 'dd' })).toBeTruthy();
    expect(screen.getAllByRole('link')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Profil' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Ubah kata sandi' }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Keluar' })).toBeTruthy();
  });
  it('returns a successful login to its guarded target', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify(actor))),
    );
    mount('/masuk?tujuan=%2Fprofil', null);
    const user = userEvent.setup();
    await user.type(
      screen.getByLabelText('NIK atau email'),
      'demo@example.com',
    );
    await user.type(
      screen.getByLabelText('Kata sandi', { exact: true }),
      'password123',
    );
    await user.click(screen.getByRole('button', { name: 'Masuk' }));
    expect(
      await screen.findByRole('heading', { name: 'Profil & Keamanan' }),
    ).toBeTruthy();
    expect(queryClient.getQueryData(meKey)).toEqual(actor);
  });
  it('hides HR navigation and redirects employee away from HR routes', async () => {
    mount('/karyawan');
    expect(
      await screen.findByRole('heading', { name: 'Beranda' }),
    ).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Data Karyawan' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Monitoring' })).toBeNull();
    expect(
      screen
        .getByRole('link', { name: 'Beranda' })
        .getAttribute('aria-current'),
    ).toBe('page');
  });
  it('allows HR to reach its screens', async () => {
    mount('/karyawan', { ...actor, role: 'HR_ADMIN' });
    expect(
      await screen.findByRole('heading', { name: 'Data Karyawan' }),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole('link', { name: 'Monitoring' }));
    expect(
      await screen.findByRole('heading', { name: 'Monitoring' }),
    ).toBeTruthy();
  });
  it('loads the session through the API when the cache is empty', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify(actor))),
    );
    render(
      <Providers>
        <MemoryRouter initialEntries={['/profil']}>
          <AppRoutes />
        </MemoryRouter>
      </Providers>,
    );
    expect(
      await screen.findByText(actor.fullName, { selector: 'dd' }),
    ).toBeTruthy();
  });
  it('redirects an expired me request to login', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(problem('UNAUTHENTICATED')),
    );
    render(
      <Providers>
        <MemoryRouter initialEntries={['/profil']}>
          <AppRoutes />
        </MemoryRouter>
      </Providers>,
    );
    expect(
      await screen.findByRole('heading', { name: 'Selamat datang' }),
    ).toBeTruthy();
  });
  it('keeps the session for a wrong current password', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(problem('INVALID_CREDENTIALS')),
    );
    mount('/profil');
    const user = userEvent.setup();
    await user.type(
      screen.getByLabelText('Kata sandi saat ini', { exact: true }),
      'wrong-password',
    );
    await user.type(
      screen.getByLabelText('Kata sandi baru', { exact: true }),
      'new-password123',
    );
    await user.type(
      screen.getByLabelText('Konfirmasi kata sandi baru', { exact: true }),
      'new-password123',
    );
    await user.click(screen.getByRole('button', { name: 'Ubah kata sandi' }));
    expect(
      await screen.findByText('NIK/email atau kata sandi salah.'),
    ).toBeTruthy();
    expect(queryClient.getQueryData(meKey)).toEqual(actor);
    expect(
      screen.getByRole('heading', { name: 'Profil & Keamanan' }),
    ).toBeTruthy();
  });
  it('validates confirmation before calling the server, then rotates the session', async () => {
    const updated = {
      ...actor,
      csrfToken: 'rotated',
      mustChangePassword: false,
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify(updated)));
    vi.stubGlobal('fetch', fetchMock);
    mount('/ganti-password', { ...actor, mustChangePassword: true });
    const user = userEvent.setup();
    await user.type(
      screen.getByLabelText('Kata sandi saat ini', { exact: true }),
      'old-password',
    );
    await user.type(
      screen.getByLabelText('Kata sandi baru', { exact: true }),
      'new-password',
    );
    await user.type(
      screen.getByLabelText('Konfirmasi kata sandi baru', { exact: true }),
      'mismatch',
    );
    await user.click(screen.getByRole('button', { name: 'Ubah kata sandi' }));
    expect(
      await screen.findByText('Konfirmasi kata sandi tidak cocok.'),
    ).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    await user.clear(
      screen.getByLabelText('Konfirmasi kata sandi baru', { exact: true }),
    );
    await user.type(
      screen.getByLabelText('Konfirmasi kata sandi baru', { exact: true }),
      'new-password',
    );
    await user.click(screen.getByRole('button', { name: 'Ubah kata sandi' }));
    expect(
      await screen.findByRole('heading', { name: 'Beranda' }),
    ).toBeTruthy();
    expect(queryClient.getQueryData(meKey)).toEqual(updated);
  });
  it.each([
    ['204', new Response(null, { status: 204 })],
    [
      'an already ended session',
      new Response(JSON.stringify({ code: 'UNAUTHENTICATED' }), {
        status: 401,
      }),
    ],
  ])(
    'logout after %s clears cached data and reaches login',
    async (_, response) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
      mount('/profil');
      queryClient.setQueryData(['private'], 'private data');
      await userEvent.click(screen.getByRole('button', { name: 'Keluar' }));
      expect(
        await screen.findByRole('heading', { name: 'Selamat datang' }),
      ).toBeTruthy();
      await waitFor(() =>
        expect(screen.getByLabelText('Lokasi').textContent).toBe('/masuk'),
      );
      expect(queryClient.getQueryData(['private'])).toBeUndefined();
      expect(queryClient.getQueryData(meKey)).toBeNull();
    },
  );
  it.each([
    [
      'cannot reach the server',
      () => Promise.reject(new TypeError('offline')),
      /Gagal keluar\. Tidak dapat terhubung/,
    ],
    [
      'gets a 503',
      () =>
        Promise.resolve(
          new Response(JSON.stringify({ code: 'UPSTREAM_UNAVAILABLE' }), {
            status: 503,
          }),
        ),
      /Gagal keluar\. Layanan sedang tidak tersedia/,
    ],
  ])('keeps the user signed in when logout %s', async (_, reply, message) => {
    vi.stubGlobal('fetch', vi.fn(reply));
    mount('/profil');
    await userEvent.click(screen.getByRole('button', { name: 'Keluar' }));
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.getByLabelText('Lokasi').textContent).toBe('/profil');
    expect(queryClient.getQueryData(meKey)).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Keluar' })).toHaveProperty(
      'disabled',
      false,
    );
  });
});
