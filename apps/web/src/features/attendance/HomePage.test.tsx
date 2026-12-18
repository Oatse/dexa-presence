import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AttendanceStatus, AttendanceToday } from '@dexa/contracts';
import { describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../lib/api';
import { HomePage } from './HomePage';

const today = (status: AttendanceStatus): AttendanceToday => ({
  workDate: '2026-12-18',
  status,
  checkInAt: status === 'BELUM_ABSEN' ? null : '2026-12-18T01:05:00.000Z',
  checkOutAt: status === 'SELESAI' ? '2026-12-18T10:35:00.000Z' : null,
  durationSeconds: status === 'SELESAI' ? 9.5 * 3600 : null,
});

describe('HomePage', () => {
  it.each(['button', 'Escape'])(
    'returns focus to Absen Masuk after closing the camera with %s',
    async (method) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(() =>
          Promise.resolve(new Response(JSON.stringify(today('BELUM_ABSEN')))),
        ),
      );
      HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
        this.querySelector('button')?.focus();
      };
      HTMLDialogElement.prototype.close = function () {
        this.open = false;
      };
      render(
        <QueryClientProvider client={queryClient}>
          <HomePage />
        </QueryClientProvider>,
      );
      const opener = await screen.findByRole('button', { name: 'Absen Masuk' });
      await userEvent.click(opener);
      const dialog = screen.getByRole('dialog', { name: 'Absen Masuk' });
      expect(dialog.contains(document.activeElement)).toBe(true);
      if (method === 'button')
        await userEvent.click(
          within(dialog).getByRole('button', { name: 'Tutup kamera' }),
        );
      else fireEvent(dialog, new Event('cancel', { cancelable: true }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(opener);
    },
  );

  it.each([
    ['BELUM_ABSEN', 'Belum Absen'],
    ['SEDANG_BEKERJA', 'Sedang Bekerja'],
    ['SELESAI', 'Selesai'],
    ['BELUM_LENGKAP', 'Belum Lengkap'],
  ] as const)('shows %s as %s', async (status, label) => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify(today(status)))),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(
      <QueryClientProvider client={queryClient}>
        <HomePage />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(label)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/attendances/me/today',
      expect.anything(),
    );
    expect(screen.queryByRole('button', { name: 'Absen Masuk' }) !== null).toBe(
      status === 'BELUM_ABSEN',
    );
    expect(
      screen.queryByRole('button', { name: 'Absen Pulang' }) !== null,
    ).toBe(status === 'SEDANG_BEKERJA');
    if (status === 'SELESAI')
      expect(screen.getByText('17:35 WIB')).toBeTruthy();
    if (status !== 'BELUM_ABSEN')
      expect(screen.getByText('08:05 WIB')).toBeTruthy();
    if (status === 'SELESAI') expect(screen.getByText('9 j 30 m')).toBeTruthy();
  });

  it('offers a retry when today cannot be loaded', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    render(
      <QueryClientProvider client={queryClient}>
        <HomePage />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByRole('button', { name: 'Coba lagi' }),
    ).toBeTruthy();
  });
});
