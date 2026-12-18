import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import type {
  MonitoringTodayResponse,
  MonitoringTodayRow,
} from '@dexa/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../lib/api';
import { MonitoringPage } from './MonitoringPage';
import { EvidenceViewer } from '../../components/shared/EvidenceViewer';

const row: MonitoringTodayRow = {
  employeeId: 'employee',
  nik: 'EMP-000002',
  fullName: 'Synthetic Employee',
  department: 'Operations',
  attendanceId: 'attendance',
  status: 'SEDANG_BEKERJA',
  checkInAt: '2026-12-18T01:05:00.000Z',
  checkOutAt: null,
  durationSeconds: null,
  evidence: ['CHECK_IN'],
};
const response: MonitoringTodayResponse = {
  data: [
    row,
    {
      ...row,
      employeeId: 'unsubmitted',
      fullName: 'Unsubmitted Employee',
      attendanceId: null,
      status: 'BELUM_ABSEN',
      checkInAt: null,
      evidence: [],
    },
    {
      ...row,
      employeeId: 'finished',
      fullName: 'Finished Employee',
      status: 'SELESAI',
      checkOutAt: '2026-12-18T10:30:00.000Z',
      evidence: ['CHECK_IN', 'CHECK_OUT'],
    },
  ],
  workDate: '2026-12-18',
  meta: { page: 1, limit: 10, total: 11, totalPages: 2 },
};
function Location() {
  return <p data-testid="location">{useLocation().search}</p>;
}
function show() {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/monitoring']}>
        <MonitoringPage />
        <Location />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
});

describe('MonitoringPage', () => {
  it('renders status, WIB date and times, offers photos only for evidence, and updates URL pagination', async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify(response))),
    );
    vi.stubGlobal('fetch', fetchMock);
    show();
    const table = await screen.findByRole('table');
    expect(within(table).getByText('Sedang Bekerja')).toBeTruthy();
    expect(within(table).getByText('Belum Absen')).toBeTruthy();
    expect(within(table).getByText('Selesai')).toBeTruthy();
    expect(within(table).getAllByText('08:05 WIB')).toHaveLength(2);
    expect(within(table).getByText('17:30 WIB')).toBeTruthy();
    expect(
      within(table).getAllByRole('button', { name: 'Foto masuk' }),
    ).toHaveLength(2);
    expect(
      within(table).getAllByRole('button', { name: 'Foto pulang' }),
    ).toHaveLength(1);
    expect(screen.getByText('Jumat, 18 Desember 2026')).toBeTruthy();
    const card = screen.getByRole('article', { name: 'Finished Employee' });
    expect(
      within(card).getByRole('button', { name: 'Foto masuk' }),
    ).toBeTruthy();
    expect(
      within(card).getByRole('button', { name: 'Foto pulang' }),
    ).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Berikutnya' }));
    expect(screen.getByTestId('location').textContent).toBe('?halaman=2');
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/monitoring/today?page=2&limit=10',
        expect.anything(),
      ),
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Sebelumnya' }),
    );
    expect(screen.getByTestId('location').textContent).toBe('?halaman=1');
  });

  it('shows an upstream failure with retry rather than an empty roster', async () => {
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
          new Response(
            JSON.stringify({
              ...response,
              data: [],
              meta: { ...response.meta, total: 0, totalPages: 0 },
            }),
          ),
        ),
    );
    show();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Coba lagi' }),
    );
    expect(
      await screen.findByText('Belum ada karyawan pada halaman ini.'),
    ).toBeTruthy();
  });
});

describe('EvidenceViewer', () => {
  it('fetches with credentials and releases the object URL on close/unmount', async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(new Blob(['synthetic jpeg'], { type: 'image/jpeg' })),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const create = vi.fn(() => 'blob:synthetic');
    const revoke = vi.fn();
    vi.stubGlobal(
      'URL',
      Object.assign(class extends URL {}, {
        createObjectURL: create,
        revokeObjectURL: revoke,
      }),
    );
    const close = vi.fn();
    const { unmount } = render(
      <EvidenceViewer
        attendanceId="attendance"
        type="CHECK_IN"
        title="Foto absensi"
        caption="Synthetic Employee · Masuk 08:05 WIB"
        onClose={close}
      />,
    );
    expect((await screen.findByRole('img')).getAttribute('src')).toBe(
      'blob:synthetic',
    );
    expect(
      screen.getByText('Synthetic Employee · Masuk 08:05 WIB'),
    ).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/attendances/attendance/evidences/check-in',
      expect.objectContaining({
        credentials: 'same-origin',
        headers: { Accept: 'image/jpeg' },
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Tutup foto' }));
    expect(close).toHaveBeenCalledOnce();
    unmount();
    expect(revoke).toHaveBeenCalledWith('blob:synthetic');
  });

  it('requests checkout evidence and retries transient errors with the translated message', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'UPSTREAM_UNAVAILABLE' }), {
          status: 503,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'NOT_FOUND' }), { status: 404 }),
      );
    vi.stubGlobal('fetch', fetchMock);
    render(
      <EvidenceViewer
        attendanceId="attendance"
        type="CHECK_OUT"
        title="Foto pulang"
        caption="Pulang 17:30 WIB"
        onClose={() => undefined}
      />,
    );
    expect(
      await screen.findByText(
        'Layanan sedang tidak tersedia. Coba lagi sebentar lagi.',
      ),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(
      await screen.findByText(
        'Foto tidak tersedia. Foto mungkin sudah kedaluwarsa atau dihapus.',
      ),
    ).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/attendances/attendance/evidences/check-out',
      expect.anything(),
    );
  });

  it('shows unavailable for a 404 and never makes an object URL', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ code: 'NOT_FOUND' }), { status: 404 }),
        ),
      ),
    );
    render(
      <EvidenceViewer
        attendanceId="attendance"
        type="CHECK_IN"
        title="Foto absensi"
        caption="Synthetic Employee · Masuk 08:05 WIB"
        onClose={() => undefined}
      />,
    );
    expect(
      await screen.findByText(
        'Foto tidak tersedia. Foto mungkin sudah kedaluwarsa atau dihapus.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });
});
