import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AttendanceStatus, AttendanceToday } from '@dexa/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { meKey, queryClient } from '../../lib/api';
import { HomePage } from './HomePage';

const today = (status: AttendanceStatus): AttendanceToday => ({
  workDate: '2026-12-18',
  status,
  checkInAt: status === 'BELUM_ABSEN' ? null : '2026-12-18T01:05:00.000Z',
  checkOutAt: status === 'SELESAI' ? '2026-12-18T10:35:00.000Z' : null,
  durationSeconds: status === 'SELESAI' ? 9.5 * 3600 : null,
});

const emptyHistory = {
  data: [],
  meta: { page: 1, limit: 100, total: 0, totalPages: 0 },
  range: { from: '2026-11-19', to: '2026-12-18' },
};
function mount(hr = false) {
  queryClient.setQueryData(meKey, {
    employeeId: 'synthetic-id',
    nik: 'EMP-000002',
    fullName: 'Pengguna Uji',
    role: hr ? 'HR_ADMIN' : 'EMPLOYEE',
    mustChangePassword: false,
    csrfToken: 'test',
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
function stubFetch(status: AttendanceStatus) {
  const mock = vi.fn((url: string) =>
    Promise.resolve(
      new Response(
        JSON.stringify(url.endsWith('/today') ? today(status) : emptyHistory),
      ),
    ),
  );
  vi.stubGlobal('fetch', mock);
  return mock;
}

afterEach(() => vi.useRealTimers());

describe('HomePage', () => {
  it.each([
    ['BELUM_ABSEN', 'Absen Masuk', 'button'],
    ['BELUM_ABSEN', 'Absen Masuk', 'Escape'],
    ['SEDANG_BEKERJA', 'Absen Pulang', 'button'],
    ['SEDANG_BEKERJA', 'Absen Pulang', 'Escape'],
  ] as const)(
    '%s returns focus to %s after closing the camera with %s',
    async (status, action, method) => {
      stubFetch(status);
      HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
        this.querySelector('button')?.focus();
      };
      HTMLDialogElement.prototype.close = function () {
        this.open = false;
      };
      mount();
      const opener = await screen.findByRole('button', { name: action });
      await userEvent.click(opener);
      const dialog = screen.getByRole('dialog', { name: action });
      expect(dialog.contains(document.activeElement)).toBe(true);
      expect(opener.hasAttribute('disabled')).toBe(true);
      expect(
        screen
          .getByRole('button', { name: 'Absen Pulang' })
          .hasAttribute('disabled'),
      ).toBe(true);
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
    const fetchMock = stubFetch(status);
    mount();
    const card = screen.getByRole('region', { name: 'Absensi hari ini' });
    expect(await within(card).findByText(label)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/attendances/me/today',
      expect.anything(),
    );
    expect(
      screen
        .getByRole('button', { name: 'Absen Masuk' })
        .hasAttribute('disabled'),
    ).toBe(status !== 'BELUM_ABSEN');
    expect(
      screen
        .getByRole('button', { name: 'Absen Pulang' })
        .hasAttribute('disabled'),
    ).toBe(status !== 'SEDANG_BEKERJA');
    if (status === 'BELUM_ABSEN')
      expect(screen.getByText('Absen masuk dulu')).toBeTruthy();
    if (status === 'SELESAI')
      expect(screen.getByText('Absensi hari ini selesai.')).toBeTruthy();
    if (status === 'SELESAI')
      expect(screen.getByText('17:35 WIB')).toBeTruthy();
    if (status !== 'BELUM_ABSEN')
      expect(screen.getByText('08:05 WIB')).toBeTruthy();
    if (status === 'SELESAI') expect(screen.getByText('9 j 30 m')).toBeTruthy();
  });

  it('offers a retry when today cannot be loaded', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url.endsWith('/today')
          ? Promise.reject(new TypeError('Failed to fetch'))
          : Promise.resolve(new Response(JSON.stringify(emptyHistory))),
      ),
    );
    mount();
    expect(
      await screen.findByRole('button', { name: 'Coba lagi' }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole('button', { name: 'Absen Masuk' })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(
      screen
        .getByRole('button', { name: 'Absen Pulang' })
        .hasAttribute('disabled'),
    ).toBe(true);
  });
});

it('summarizes the entire default range and lists only the five latest records', async () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({
    ...today(
      i < 12 ? 'SELESAI' : i === 12 ? 'BELUM_LENGKAP' : 'SEDANG_BEKERJA',
    ),
    attendanceId: `synthetic-${i}`,
    workDate: `2026-12-${String(18 - i).padStart(2, '0')}`,
    durationSeconds: i < 12 ? (i % 2 ? 8 : 6) * 3600 : null,
    evidence: [],
  }));
  const mock = stubFetch('BELUM_ABSEN');
  mock.mockImplementation((url: string) =>
    Promise.resolve(
      new Response(
        JSON.stringify(
          url.endsWith('/today')
            ? today('BELUM_ABSEN')
            : {
                ...emptyHistory,
                data: rows,
                meta: { page: 1, limit: 100, total: 14, totalPages: 1 },
              },
        ),
      ),
    ),
  );
  mount();
  const section = screen.getByRole('region', { name: '30 hari terakhir' });
  expect(await within(section).findByText('12')).toBeTruthy();
  expect(within(section).getByText('1')).toBeTruthy();
  expect(within(section).getByText('7 j 0 m')).toBeTruthy();
  const list = screen.getByRole('region', { name: 'Riwayat terbaru' });
  expect(within(list).getAllByRole('listitem')).toHaveLength(5);
  expect(within(list).getByText('Jumat, 18 Desember 2026')).toBeTruthy();
  expect(within(list).queryByText('Minggu, 13 Desember 2026')).toBeNull();
  expect(
    screen.getByRole('link', { name: 'Lihat semua' }).getAttribute('href'),
  ).toBe('/riwayat');
  expect(mock).toHaveBeenCalledWith(
    '/api/v1/attendances/me?limit=100',
    expect.anything(),
  );
  expect(
    mock.mock.calls.filter(([url]) => url.includes('/attendances/me?')),
  ).toHaveLength(1);
  expect(
    screen.queryByRole('region', { name: 'Hari ini di kantor' }),
  ).toBeNull();
  expect(
    mock.mock.calls.some(([url]) => url.includes('/monitoring/summary')),
  ).toBe(false);
});

it('shows empty history and no average when there are no completed days', async () => {
  stubFetch('BELUM_ABSEN');
  mount();
  expect(
    await screen.findByText('Belum ada absensi dalam 30 hari terakhir.'),
  ).toBeTruthy();
  const section = screen.getByRole('region', { name: '30 hari terakhir' });
  expect(within(section).getAllByText('0')).toHaveLength(2);
  expect(within(section).getByText('—')).toBeTruthy();
});

it('keeps attendance usable when history fails and retries history independently', async () => {
  let failed = true;
  const mock = stubFetch('BELUM_ABSEN');
  mock.mockImplementation((url: string) =>
    Promise.resolve(
      url.endsWith('/today')
        ? new Response(JSON.stringify(today('BELUM_ABSEN')))
        : failed
          ? new Response(JSON.stringify({ code: 'UPSTREAM_UNAVAILABLE' }), {
              status: 503,
            })
          : new Response(JSON.stringify(emptyHistory)),
    ),
  );
  mount();
  const section = screen.getByRole('region', { name: '30 hari terakhir' });
  const recent = screen.getByRole('region', { name: 'Riwayat terbaru' });
  expect(
    await within(recent).findByRole('button', { name: 'Coba lagi' }),
  ).toBeTruthy();
  const retry = await within(section).findByRole('button', {
    name: 'Coba lagi',
  });
  expect(
    screen
      .getByRole('button', { name: 'Absen Masuk' })
      .hasAttribute('disabled'),
  ).toBe(false);
  failed = false;
  await userEvent.click(retry);
  expect(
    await within(recent).findByText(
      'Belum ada absensi dalam 30 hari terakhir.',
    ),
  ).toBeTruthy();
  expect(within(section).getAllByText('0')).toHaveLength(2);
  expect(
    mock.mock.calls.filter(([url]) => url.endsWith('/today')),
  ).toHaveLength(1);
});

it('loads HR totals independently, never substitutes zeros during an outage, and retries', async () => {
  let failed = true;
  const mock = stubFetch('BELUM_ABSEN');
  mock.mockImplementation((url: string) =>
    Promise.resolve(
      url.includes('/monitoring/summary')
        ? failed
          ? new Response(JSON.stringify({ code: 'UPSTREAM_TIMEOUT' }), {
              status: 504,
            })
          : new Response(
              JSON.stringify({
                total: 26,
                belumAbsen: 10,
                sedangBekerja: 9,
                selesai: 7,
                workDate: '2026-12-18',
              }),
            )
        : new Response(
            JSON.stringify(
              url.endsWith('/today') ? today('BELUM_ABSEN') : emptyHistory,
            ),
          ),
    ),
  );
  mount(true);
  const office = screen.getByRole('region', { name: 'Hari ini di kantor' });
  expect(
    await within(office).findByText('Data absensi sedang tidak tersedia'),
  ).toBeTruthy();
  expect(within(office).queryByText('0')).toBeNull();
  expect(
    await screen.findByText('Belum ada absensi dalam 30 hari terakhir.'),
  ).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Absen Masuk' })).toBeTruthy();
  failed = false;
  await userEvent.click(
    within(office).getByRole('button', { name: 'Coba lagi' }),
  );
  for (const value of ['26', '10', '9', '7'])
    expect(await within(office).findByText(value)).toBeTruthy();
  expect(
    within(office)
      .getByRole('link', { name: 'Monitoring' })
      .getAttribute('href'),
  ).toBe('/monitoring');
});

it('shows skeletons while each dashboard block loads', () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise<Response>(() => undefined)),
  );
  mount(true);
  expect(
    screen
      .getByRole('button', { name: 'Absen Masuk' })
      .hasAttribute('disabled'),
  ).toBe(true);
  expect(
    screen
      .getByRole('button', { name: 'Absen Pulang' })
      .hasAttribute('disabled'),
  ).toBe(true);
  expect(screen.getByLabelText('Memuat riwayat pribadi')).toBeTruthy();
  expect(screen.getByLabelText('Memuat riwayat terbaru')).toBeTruthy();
  expect(screen.getByLabelText('Memuat ringkasan kantor')).toBeTruthy();
});

describe('live work time', () => {
  afterEach(() => vi.useRealTimers());

  it('counts time since the server check-in and ticks every minute', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-18T04:17:30.000Z'));
    const mock = stubFetch('SEDANG_BEKERJA');
    mock.mockImplementation((url: string) =>
      Promise.resolve(
        new Response(
          JSON.stringify(
            url.endsWith('/today')
              ? today('SEDANG_BEKERJA')
              : {
                  ...emptyHistory,
                  data: [
                    {
                      ...today('SEDANG_BEKERJA'),
                      attendanceId: 'live',
                      evidence: [],
                    },
                  ],
                },
          ),
        ),
      ),
    );
    mount();
    const card = screen.getByRole('region', { name: 'Absensi hari ini' });
    expect(await within(card).findByText('3 j 12 m')).toBeTruthy();
    expect(within(card).getByText(/Sudah bekerja/)).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    const chart = screen.getByRole('figure', { name: 'Durasi kerja harian' });
    expect(
      within(chart).getByTitle(
        'Jumat, 18 Desember 2026: Sedang Bekerja · 3 j 13 m',
      ),
    ).toBeTruthy();
    expect(within(chart).getByRole('list').textContent).toContain(
      'Sedang Bekerja · 3 j 13 m',
    );
    expect(within(card).getByText('3 j 13 m')).toBeTruthy();
  });

  it.each([
    ['SELESAI', /^Total/],
    ['BELUM_ABSEN', null],
  ] as const)(
    '%s sets the work-time line under the clock',
    async (status, line) => {
      stubFetch(status);
      mount();
      const card = screen.getByRole('region', { name: 'Absensi hari ini' });
      await within(card).findByText(
        status === 'SELESAI' ? 'Selesai' : 'Belum Absen',
      );
      if (line) expect(within(card).getByText(line)).toBeTruthy();
      else expect(within(card).queryByText(/Sudah bekerja|^Total/)).toBeNull();
    },
  );
});

it('maps each day to worked hours, status marks and an accessible duration', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-18T04:17:00.000Z'));
  const rows = (
    [
      ['2026-12-18', 'SEDANG_BEKERJA'],
      ['2026-12-17', 'SELESAI'],
      ['2026-12-15', 'BELUM_LENGKAP'],
    ] as const
  ).map(([workDate, status], i) => ({
    ...today(status),
    attendanceId: `synthetic-${i}`,
    workDate,
    evidence: [],
  }));
  const mock = stubFetch('BELUM_ABSEN');
  mock.mockImplementation((url: string) =>
    Promise.resolve(
      new Response(
        JSON.stringify(
          url.endsWith('/today')
            ? today('BELUM_ABSEN')
            : { ...emptyHistory, data: rows },
        ),
      ),
    ),
  );
  mount();
  const chart = await screen.findByRole('figure', {
    name: 'Durasi kerja harian',
  });
  const list = within(chart).getByRole('list', {
    name: 'Durasi harian 30 hari terakhir',
  });
  const days = within(list).getAllByRole('listitem');
  expect(days).toHaveLength(30);
  expect(days[0]!.textContent).toBe(
    'Kamis, 19 November 2026: Tidak ada catatan · Durasi —',
  );
  expect(days.at(-1)!.textContent).toBe(
    'Jumat, 18 Desember 2026: Sedang Bekerja · 3 j 12 m',
  );
  expect(days.at(-2)!.textContent).toBe(
    'Kamis, 17 Desember 2026: Selesai · 9 j 30 m',
  );
  expect(days.at(-3)!.textContent).toBe(
    'Rabu, 16 Desember 2026: Tidak ada catatan · Durasi —',
  );
  expect(days.at(-4)!.textContent).toBe(
    'Selasa, 15 Desember 2026: Belum Lengkap · Durasi —',
  );
  const bars = chart.querySelectorAll<HTMLElement>('[title] > span');
  expect(bars).toHaveLength(30);
  expect(bars[28]!.className).toContain('bg-neutral-800');
  expect(bars[26]!.className).toContain('bg-warning');
  expect(bars[26]!.style.height).toBe('6px');
  expect(bars[29]!.className).toContain('bg-info');
  expect(bars[0]!.className).toContain('bg-border-strong');
  expect(bars[0]!.style.height).toBe('2px');
  expect(bars[28]!.style.height).toBe('max(2px, 95%)');
  expect(bars[29]!.style.height).toBe('max(2px, 32%)');
  expect(within(chart).getByText('10 j')).toBeTruthy();
  for (const [i, bar] of [...bars].entries())
    expect(bar.parentElement!.title).toBe(days[i]!.textContent);
});

it('hides office proportions when there are no eligible employees', async () => {
  const mock = stubFetch('BELUM_ABSEN');
  mock.mockImplementation((url: string) =>
    Promise.resolve(
      new Response(
        JSON.stringify(
          url.includes('/monitoring/summary')
            ? {
                total: 0,
                belumAbsen: 0,
                sedangBekerja: 0,
                selesai: 0,
                workDate: '2026-12-18',
              }
            : url.endsWith('/today')
              ? today('BELUM_ABSEN')
              : emptyHistory,
        ),
      ),
    ),
  );
  mount(true);
  const office = screen.getByRole('region', { name: 'Hari ini di kantor' });
  expect(await within(office).findAllByText('0')).toHaveLength(4);
  expect(within(office).queryByRole('list')).toBeNull();
  expect(office.querySelector('[style]')).toBeNull();
});

it('scales long completed days to the axis maximum', async () => {
  const mock = stubFetch('BELUM_ABSEN');
  mock.mockImplementation((url: string) =>
    Promise.resolve(
      new Response(
        JSON.stringify(
          url.endsWith('/today')
            ? today('BELUM_ABSEN')
            : {
                ...emptyHistory,
                range: { from: '2026-12-17', to: '2026-12-18' },
                data: [
                  {
                    ...today('SELESAI'),
                    workDate: '2026-12-17',
                    durationSeconds: 16 * 3600,
                    attendanceId: 'long',
                    evidence: [],
                  },
                  {
                    ...today('SELESAI'),
                    durationSeconds: 8 * 3600,
                    attendanceId: 'reference',
                    evidence: [],
                  },
                ],
              },
        ),
      ),
    ),
  );
  mount();
  const chart = await screen.findByRole('figure', {
    name: 'Durasi kerja harian',
  });
  const marks = chart.querySelectorAll<HTMLElement>('[title] > span');
  expect(marks[0]!.style.height).toBe('max(2px, 100%)');
  expect(marks[1]!.style.height).toBe('max(2px, 50%)');
  expect(within(chart).getByText('16 j')).toBeTruthy();
});
