import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AttendanceDetail } from '@dexa/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../lib/api';
import { EvidenceViewer } from './EvidenceViewer';

const mapLoaded = vi.fn();
vi.mock('./AttendanceLocationMap', () => {
  mapLoaded();
  return { default: () => <div role="region" aria-label="Peta lokasi" /> };
});

const detail: AttendanceDetail = {
  attendanceId: 'attendance',
  workDate: '2026-12-17',
  status: 'SELESAI',
  checkInAt: '2026-12-17T01:05:00.000Z',
  checkOutAt: '2026-12-17T11:02:47.000Z',
  durationSeconds: 35867,
  evidence: ['CHECK_IN', 'CHECK_OUT'],
  expiredEvidence: [],
  employee: {
    employeeId: 'employee',
    nik: 'EMP-000002',
    fullName: 'Synthetic Employee',
    department: 'Operations',
    status: 'ACTIVE',
  },
  checkInLocation: null,
  checkOutLocation: {
    latitude: -6.255011,
    longitude: 106.799087,
    accuracyM: 12,
    altitudeM: null,
    deviceCapturedAt: '2026-12-17T11:02:40.000Z',
  },
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const jpeg = () => new Response(new Blob(['jpeg'], { type: 'image/jpeg' }));

/** Routes the photo and detail requests separately so each can fail on its own. */
function mockApi(
  photo: () => Response = jpeg,
  metadata: () => Response = () => json(detail),
) {
  const fetchMock = vi.fn((url: string) =>
    Promise.resolve(url.includes('/evidences/') ? photo() : metadata()),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
function show(type: 'CHECK_IN' | 'CHECK_OUT', onClose = vi.fn()) {
  return render(
    <QueryClientProvider client={queryClient}>
      <EvidenceViewer
        attendanceId="attendance"
        type={type}
        title="Foto absensi"
        onClose={onClose}
      />
    </QueryClientProvider>,
  );
}

const create = vi.fn(() => 'blob:synthetic');
const revoke = vi.fn();
beforeEach(() => {
  mapLoaded.mockClear();
  create.mockClear();
  revoke.mockClear();
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  vi.stubGlobal(
    'URL',
    Object.assign(class extends URL {}, {
      createObjectURL: create,
      revokeObjectURL: revoke,
    }),
  );
});

describe('EvidenceViewer', () => {
  it('fetches with credentials and releases the object URL on close/unmount', async () => {
    const fetchMock = mockApi();
    const close = vi.fn();
    const { unmount } = show('CHECK_IN', close);
    expect((await screen.findByRole('img')).getAttribute('src')).toBe(
      'blob:synthetic',
    );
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

  it('stamps server time and identity, links the location and loads the map only on request', async () => {
    mockApi();
    show('CHECK_OUT');
    const caption = await screen.findByText(/^ABSEN PULANG.*WIB\./);
    expect(caption.textContent).toBe(
      'ABSEN PULANG | Synthetic Employee (EMP-000002). Kamis, 17 Desember 2026 18.02.47 WIB. Lat -6.255011 Long 106.799087 ±12 m',
    );
    expect(
      screen
        .getByRole('link', { name: /Buka di OpenStreetMap/ })
        .getAttribute('href'),
    ).toBe(
      'https://www.openstreetmap.org/?mlat=-6.255011&mlon=106.799087#map=17/-6.255011/106.799087',
    );
    expect(mapLoaded).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole('button', { name: 'Lihat di peta' }),
    );
    expect(
      await screen.findByRole('region', { name: 'Peta lokasi' }),
    ).toBeTruthy();
    expect(mapLoaded).toHaveBeenCalledOnce();
    expect(screen.getByText(/penyedia menerima alamat IP/)).toBeTruthy();
  });

  it('says the location is unavailable only when the detail has none', async () => {
    mockApi();
    show('CHECK_IN');
    expect(
      (await screen.findByText(/^ABSEN MASUK.*WIB\./)).textContent,
    ).toContain('Lokasi tidak tersedia');
    expect(screen.queryByRole('button', { name: 'Lihat di peta' })).toBeNull();
  });

  it('keeps the photo when the detail fails and retries only the detail', async () => {
    let fail = true;
    const fetchMock = mockApi(jpeg, () =>
      fail ? json({ code: 'UPSTREAM_UNAVAILABLE' }, 503) : json(detail),
    );
    show('CHECK_OUT');
    expect(await screen.findByRole('img')).toBeTruthy();
    expect(
      await screen.findByText('Keterangan absensi tidak dapat dimuat.'),
    ).toBeTruthy();
    expect(screen.queryByText(/Lokasi tidak tersedia/)).toBeNull();
    fail = false;
    await userEvent.click(
      screen.getByRole('button', { name: 'Muat ulang keterangan' }),
    );
    expect(await screen.findByText(/^ABSEN PULANG.*WIB\./)).toBeTruthy();
    expect(
      fetchMock.mock.calls.filter(([url]) => url.includes('/evidences/')),
    ).toHaveLength(1);
  });

  it('retries transient photo errors with the translated message, then explains a 404', async () => {
    const photos = [json({ code: 'UPSTREAM_UNAVAILABLE' }, 503), json({}, 404)];
    mockApi(() => photos.shift()!);
    show('CHECK_OUT');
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
    expect(screen.queryByRole('img')).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });
});
