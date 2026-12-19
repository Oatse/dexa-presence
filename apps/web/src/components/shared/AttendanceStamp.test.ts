import { describe, expect, it } from 'vitest';
import { stampLines } from './AttendanceStamp';

describe('stampLines', () => {
  it('formats identity, WIB time with seconds and the device location', () => {
    expect(
      stampLines({
        type: 'CHECK_OUT',
        identity: { fullName: 'Synthetic Employee', nik: 'EMP-000002' },
        at: '2026-12-17T11:02:47.000Z',
        location: {
          latitude: -6.255011,
          longitude: 106.799087,
          accuracyM: 12.4,
          altitudeM: 55,
          deviceCapturedAt: null,
        },
      }),
    ).toEqual([
      'ABSEN PULANG | Synthetic Employee (EMP-000002)',
      'Kamis, 17 Desember 2026 18.02.47 WIB',
      'Lat -6.255011 Long 106.799087 ±12 m Alt 55 m',
    ]);
  });

  it('keeps zero coordinates, shows a missing altitude and a missing location', () => {
    const at = new Date('2026-12-17T01:00:00.000Z');
    expect(
      stampLines({
        type: 'CHECK_IN',
        at,
        location: {
          latitude: 0,
          longitude: 0,
          accuracyM: 5,
          altitudeM: null,
          deviceCapturedAt: null,
        },
      }),
    ).toEqual([
      'ABSEN MASUK',
      'Kamis, 17 Desember 2026 08.00.00 WIB',
      'Lat 0.000000 Long 0.000000 ±5 m Alt — m',
    ]);
    expect(stampLines({ type: 'CHECK_IN', at, location: null })[2]).toBe(
      'Lokasi tidak tersedia',
    );
  });
});
