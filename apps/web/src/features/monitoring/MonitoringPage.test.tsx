import { QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import type {
  AttendanceRecord,
  MonitoringTodayResponse,
  MonitoringTodayRow,
} from '@dexa/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../lib/api';
import { employeeIdentity, MonitoringPage } from './MonitoringPage';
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
const summary = {
  workDate: '2026-12-18',
  total: 11,
  belumAbsen: 5,
  sedangBekerja: 4,
  selesai: 2,
};
const record: AttendanceRecord = {
  attendanceId: 'attendance',
  workDate: '2026-12-18',
  status: 'SEDANG_BEKERJA',
  checkInAt: row.checkInAt!,
  checkOutAt: null,
  durationSeconds: null,
  evidence: ['CHECK_IN'],
  employee: {
    employeeId: row.employeeId,
    nik: row.nik,
    fullName: row.fullName,
    department: row.department,
    status: 'INACTIVE',
  },
};
const historyResponse = {
  data: [record],
  meta: response.meta,
  range: { from: '2026-11-19', to: '2026-12-18' },
};
function mockApi(override?: (url: string) => Response | undefined) {
  const fetchMock = vi.fn((url: string) => {
    const overridden = override?.(url);
    if (overridden) return Promise.resolve(overridden);
    const path = new URL(url, 'http://localhost').pathname;
    const data = path.endsWith('/departments')
      ? [{ id: 'ops', name: 'Operations', code: 'OPS' }]
      : path.endsWith('/summary')
        ? summary
        : path.endsWith('/today')
          ? response
          : path.endsWith('/attendances')
            ? historyResponse
            : record;
    return Promise.resolve(new Response(JSON.stringify(data)));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
function show(url = '/monitoring') {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[url]}>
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
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

describe('MonitoringPage', () => {
  it('renders status, WIB date and times, offers photos only for evidence, and updates URL pagination', async () => {
    const fetchMock = mockApi();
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
    let failed = true;
    mockApi((url) =>
      url.includes('/today')
        ? failed
          ? new Response(JSON.stringify({ code: 'UPSTREAM_UNAVAILABLE' }), {
              status: 503,
            })
          : new Response(JSON.stringify({ ...response, data: [] }))
        : undefined,
    );
    show();
    expect(
      await screen.findByText('Data absensi sedang tidak tersedia'),
    ).toBeTruthy();
    expect(screen.queryByText(/Tidak ada karyawan/)).toBeNull();
    failed = false;
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(
      await screen.findByText('Tidak ada karyawan sesuai filter.'),
    ).toBeTruthy();
  });
});

it('submits nonempty filters, resets the page, and toggles summary status without filtering counts', async () => {
  const fetchMock = mockApi();
  show('/monitoring?halaman=2');
  await screen.findByRole('table');
  await userEvent.type(screen.getByLabelText('Cari'), 'Synthetic');
  await userEvent.selectOptions(screen.getByLabelText('Departemen'), 'ops');
  await userEvent.click(screen.getByRole('button', { name: 'Terapkan' }));
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/monitoring/today?page=1&limit=10&q=Synthetic&departmentId=ops',
      expect.anything(),
    ),
  );
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/v1/monitoring/summary?q=Synthetic&departmentId=ops',
    expect.anything(),
  );
  const working = screen.getByRole('button', { name: 'Sedang Bekerja 4' });
  await userEvent.click(working);
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/monitoring/today?page=1&limit=10&q=Synthetic&departmentId=ops&status=SEDANG_BEKERJA',
      expect.anything(),
    ),
  );
  expect(working.getAttribute('aria-pressed')).toBe('true');
  await userEvent.click(working);
  expect(screen.getByTestId('location').textContent).not.toContain('status=');
  for (const [url] of fetchMock.mock.calls) {
    for (const value of new URL(url, 'http://localhost').searchParams.values())
      expect(value).not.toBe('');
    if (url.includes('/summary')) expect(url).not.toContain('status');
  }
});

it('switches tabs with keyboard links and preserves separate URL filters, dates and pages', async () => {
  const fetchMock = mockApi();
  show('/monitoring?q=Today&halaman=2');
  await screen.findByRole('table');
  const link = screen.getByRole('link', { name: 'Riwayat' });
  link.focus();
  await userEvent.keyboard('{Enter}');
  await screen.findByRole('table', { name: 'Riwayat absensi karyawan' });
  expect(screen.getByTestId('location').textContent).toContain('tab=riwayat');
  expect(screen.getByLabelText<HTMLInputElement>('Cari').value).toBe('');
  expect(screen.getByLabelText<HTMLInputElement>('Dari').value).toBe(
    '2026-11-19',
  );
  expect(screen.getByLabelText<HTMLInputElement>('Sampai').value).toBe(
    '2026-12-18',
  );
  expect(within(screen.getByRole('table')).getByText('Nonaktif')).toBeTruthy();
  expect(
    within(screen.getByRole('article')).getByText('Nonaktif'),
  ).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/v1/attendances?page=1&limit=10',
    expect.anything(),
  );
  await userEvent.type(screen.getByLabelText('Cari'), 'History');
  await userEvent.selectOptions(
    screen.getByLabelText('Status'),
    'BELUM_LENGKAP',
  );
  await userEvent.click(screen.getByRole('button', { name: 'Terapkan' }));
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/attendances?page=1&limit=10&q=History&status=BELUM_LENGKAP&from=2026-11-19&to=2026-12-18',
      expect.anything(),
    ),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Berikutnya' }));
  await userEvent.click(screen.getByRole('link', { name: 'Hari ini' }));
  expect(screen.getByLabelText<HTMLInputElement>('Cari').value).toBe('Today');
  expect(
    new URLSearchParams(screen.getByTestId('location').textContent ?? '').get(
      'halaman',
    ),
  ).toBe('2');
  await userEvent.click(screen.getByRole('link', { name: 'Riwayat' }));
  expect(screen.getByLabelText<HTMLInputElement>('Cari').value).toBe('History');
  expect(screen.getByLabelText<HTMLSelectElement>('Status').value).toBe(
    'BELUM_LENGKAP',
  );
  expect(
    new URLSearchParams(screen.getByTestId('location').textContent ?? '').get(
      'halaman',
    ),
  ).toBe('2');
});

it('keeps table visible when summary fails and exposes an accessible note and retry', async () => {
  mockApi((url) =>
    url.includes('/summary')
      ? new Response(JSON.stringify({ code: 'UPSTREAM_TIMEOUT' }), {
          status: 504,
        })
      : undefined,
  );
  show();
  await screen.findByRole('table');
  expect(
    await screen.findByText('Ringkasan absensi sedang tidak tersedia.'),
  ).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Total karyawan —' })).toBeTruthy();
  expect(
    screen.getByRole('button', { name: 'Muat ulang ringkasan' }),
  ).toBeTruthy();
});

it('validates history ranges before requesting and allows exactly 366 dates', async () => {
  const fetchMock = mockApi();
  show('/monitoring?tab=riwayat&halaman=2');
  await screen.findByRole('table');
  const initialCalls = fetchMock.mock.calls.length;
  for (const from of ['2026-12-19', '2025-12-17']) {
    await userEvent.clear(screen.getByLabelText('Dari'));
    await userEvent.type(screen.getByLabelText('Dari'), from);
    await userEvent.click(screen.getByRole('button', { name: 'Terapkan' }));
    expect(screen.getByText(/paling lama 366 hari/)).toBeTruthy();
    expect(fetchMock.mock.calls.length).toBe(initialCalls);
  }
  await userEvent.clear(screen.getByLabelText('Dari'));
  await userEvent.type(screen.getByLabelText('Dari'), '2025-12-18');
  await userEvent.click(screen.getByRole('button', { name: 'Terapkan' }));
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/attendances?page=1&limit=10&from=2025-12-18&to=2026-12-18',
      expect.anything(),
    ),
  );
});

it('loads read-only detail and opens its existing evidence, closes back to detail', async () => {
  const fetchMock = mockApi((url) =>
    url.includes('/evidences/')
      ? new Response(new Blob(['jpeg'], { type: 'image/jpeg' }))
      : undefined,
  );
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:detail');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  show('/monitoring?tab=riwayat');
  const table = await screen.findByRole('table');
  await userEvent.click(within(table).getByRole('button', { name: 'Detail' }));
  const dialog = await screen.findByRole('dialog', { name: 'Detail absensi' });
  expect(await within(dialog).findByText(row.fullName)).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/v1/attendances/attendance',
    expect.anything(),
  );
  expect(within(dialog).queryByRole('textbox')).toBeNull();
  await userEvent.click(
    within(dialog).getByRole('button', { name: 'Foto masuk' }),
  );
  const photo = await screen.findByRole('dialog', { name: 'Foto masuk' });
  expect((await within(photo).findByRole('img')).getAttribute('src')).toBe(
    'blob:detail',
  );
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/v1/attendances/attendance/evidences/check-in',
    expect.anything(),
  );
  await userEvent.click(
    within(photo).getByRole('button', { name: 'Tutup foto' }),
  );
  expect(screen.queryByRole('dialog', { name: 'Foto masuk' })).toBeNull();
  await userEvent.click(
    within(dialog).getByRole('button', { name: 'Foto masuk' }),
  );
  const reopened = await screen.findByRole('dialog', { name: 'Foto masuk' });
  fireEvent(reopened, new Event('cancel', { cancelable: true }));
  expect(screen.getByRole('dialog', { name: 'Detail absensi' })).toBe(dialog);
  expect(dialog.hasAttribute('open')).toBe(true);
  expect(screen.queryByRole('dialog', { name: 'Foto masuk' })).toBeNull();
  await userEvent.click(
    within(dialog).getByRole('button', { name: 'Tutup detail' }),
  );
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('history timeout is an outage, not an empty range', async () => {
  mockApi((url) =>
    new URL(url, 'http://localhost').pathname === '/api/v1/attendances'
      ? new Response(JSON.stringify({ code: 'UPSTREAM_TIMEOUT' }), {
          status: 504,
        })
      : undefined,
  );
  show('/monitoring?tab=riwayat');
  expect(
    await screen.findByText('Data absensi sedang tidak tersedia'),
  ).toBeTruthy();
  expect(screen.queryByText('Tidak ada absensi pada rentang ini.')).toBeNull();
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

it('extracts the same identity from today and inactive history without changing attendance status', () => {
  const employee = { ...row, status: 'INACTIVE' as const };
  const historical = { ...record, employee };
  expect(employeeIdentity(row)).toBe(row);
  expect(employeeIdentity(historical)).toBe(employee);
  expect(historical.status).toBe(record.status);
});
