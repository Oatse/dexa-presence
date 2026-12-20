import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { expect, it, vi } from 'vitest';
import type { AttendanceHistoryResponse } from '@dexa/contracts';
import { queryClient } from '../../lib/api';
import { HistoryPage } from './HistoryPage';

const response: AttendanceHistoryResponse = {
  data: [
    {
      attendanceId: 'synthetic',
      workDate: '2026-12-17',
      status: 'SELESAI',
      checkInAt: '2026-12-17T01:00:00Z',
      checkOutAt: '2026-12-17T09:30:00Z',
      durationSeconds: 30600,
      evidence: ['CHECK_IN', 'CHECK_OUT'],
      expiredEvidence: [],
    },
    {
      attendanceId: 'open',
      workDate: '2026-12-16',
      status: 'BELUM_LENGKAP',
      checkInAt: '2026-12-16T01:00:00Z',
      checkOutAt: null,
      durationSeconds: null,
      evidence: [],
      expiredEvidence: [],
    },
  ],
  meta: { page: 2, limit: 10, total: 12, totalPages: 2 },
  range: { from: '2026-11-19', to: '2026-12-18' },
};
function Location() {
  return <p data-testid="location">{useLocation().search}</p>;
}
function show() {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/riwayat?halaman=2']}>
        <HistoryPage />
        <Location />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('renders personal rows, WIB times, duration and both photos, applies URL dates and resets pagination', async () => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(new Response(JSON.stringify(response))),
  );
  vi.stubGlobal('fetch', fetchMock);
  show();
  const table = await screen.findByRole('table');
  for (const text of [
    'Selesai',
    'Belum Lengkap',
    '8 j 30 m',
    '08:00 WIB',
    '16:30 WIB',
  ])
    expect(within(table).getAllByText(text).length).toBeGreaterThan(0);
  expect(
    within(table).getByRole('button', { name: 'Foto masuk' }),
  ).toBeTruthy();
  expect(
    within(table).getByRole('button', { name: 'Foto pulang' }),
  ).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>('Dari').value).toBe(
    '2026-11-19',
  );
  await userEvent.clear(screen.getByLabelText('Dari'));
  await userEvent.type(screen.getByLabelText('Dari'), '2026-12-01');
  await userEvent.click(screen.getByRole('button', { name: 'Terapkan' }));
  expect(screen.getByTestId('location').textContent).toBe(
    '?dari=2026-12-01&sampai=2026-12-18',
  );
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/attendances/me?page=1&limit=10&from=2026-12-01&to=2026-12-18',
      expect.anything(),
    ),
  );
});
it('shows an empty range and can retry an upstream failure', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'UPSTREAM_UNAVAILABLE' }), {
          status: 503,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ...response, data: [] })),
      ),
  );
  show();
  await userEvent.click(
    await screen.findByRole('button', { name: 'Coba lagi' }),
  );
  expect(
    await screen.findByText('Belum ada absensi pada rentang ini.'),
  ).toBeTruthy();
});

it('sends personal history sorting and removes pagination from the URL', async () => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(new Response(JSON.stringify(response))),
  );
  vi.stubGlobal('fetch', fetchMock);
  show();
  const table = await screen.findByRole('table');
  await userEvent.click(within(table).getByRole('button', { name: 'Tanggal' }));
  expect(screen.getByTestId('location').textContent).toBe(
    '?urut=workDate&arah=asc',
  );
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/attendances/me?page=1&limit=10&sort=workDate&order=asc',
      expect.anything(),
    ),
  );
});

it('rejects a reversed or over-366-day range without calling the server', async () => {
  const fetchMock = vi.fn(() =>
    Promise.resolve(new Response(JSON.stringify(response))),
  );
  vi.stubGlobal('fetch', fetchMock);
  show();
  await screen.findByRole('table');
  const calls = fetchMock.mock.calls.length;
  for (const from of ['2026-12-19', '2025-12-17']) {
    await userEvent.clear(screen.getByLabelText('Dari'));
    await userEvent.type(screen.getByLabelText('Dari'), from);
    await userEvent.click(screen.getByRole('button', { name: 'Terapkan' }));
    expect(screen.getByText(/paling lama 366 hari/)).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('?halaman=2');
  }
  // 2025-12-18 → 2026-12-18 is exactly 366 dates and is accepted.
  await userEvent.clear(screen.getByLabelText('Dari'));
  await userEvent.type(screen.getByLabelText('Dari'), '2025-12-18');
  await userEvent.click(screen.getByRole('button', { name: 'Terapkan' }));
  expect(screen.queryByText(/paling lama 366 hari/)).toBeNull();
  expect(fetchMock.mock.calls.length).toBeGreaterThan(calls);
});
