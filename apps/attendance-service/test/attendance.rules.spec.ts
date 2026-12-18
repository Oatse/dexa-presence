import {
  durationSeconds,
  status,
  workDate,
} from '../src/modules/attendance/attendance.rules';

const at = (iso: string) => new Date(iso);

describe('workDate', () => {
  it('changes date at 17:00 UTC, which is WIB midnight', () => {
    expect(workDate(at('2026-12-17T16:59:59.999Z'))).toBe('2026-12-17');
    expect(workDate(at('2026-12-17T17:00:00.000Z'))).toBe('2026-12-18');
  });
  it('crosses the year boundary in WIB, not UTC', () => {
    expect(workDate(at('2026-12-31T16:59:59.999Z'))).toBe('2026-12-31');
    expect(workDate(at('2026-12-31T17:00:00.000Z'))).toBe('2027-01-01');
    expect(workDate(at('2027-01-01T00:00:00.000Z'))).toBe('2027-01-01');
  });
});

describe('status and duration', () => {
  const today = '2026-12-18';
  const checkInAt = at('2026-12-18T01:00:00.000Z');

  it('has no session before check-in', () => {
    expect(status(null, today)).toBe('BELUM_ABSEN');
  });
  it('is working with a blank duration after today check-in', () => {
    const row = { workDate: today, checkInAt, checkOutAt: null };
    expect(status(row, today)).toBe('SEDANG_BEKERJA');
    expect(durationSeconds(row)).toBeNull();
  });
  it('is done with the elapsed interval after checkout', () => {
    const row = {
      workDate: today,
      checkInAt,
      checkOutAt: at('2026-12-18T09:30:15.999Z'),
    };
    expect(status(row, today)).toBe('SELESAI');
    expect(durationSeconds(row)).toBe(8 * 3600 + 30 * 60 + 15);
  });
  it('keeps a past completed session done', () => {
    const row = {
      workDate: '2026-12-17',
      checkInAt: at('2026-12-17T01:00:00.000Z'),
      checkOutAt: at('2026-12-17T02:00:00.000Z'),
    };
    expect(status(row, today)).toBe('SELESAI');
    expect(durationSeconds(row)).toBe(3600);
  });
  it('marks yesterday open session incomplete while today is not started', () => {
    const yesterday = {
      workDate: '2026-12-17',
      checkInAt: at('2026-12-17T01:00:00.000Z'),
      checkOutAt: null,
    };
    expect(status(yesterday, today)).toBe('BELUM_LENGKAP');
    expect(durationSeconds(yesterday)).toBeNull();
    expect(status(null, today)).toBe('BELUM_ABSEN');
  });
  it('is zero when checkout happens in the same instant', () => {
    expect(
      durationSeconds({ workDate: today, checkInAt, checkOutAt: checkInAt }),
    ).toBe(0);
  });
});
