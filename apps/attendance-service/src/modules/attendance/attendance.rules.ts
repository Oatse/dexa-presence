export type AttendanceStatus =
  'BELUM_ABSEN' | 'SEDANG_BEKERJA' | 'SELESAI' | 'BELUM_LENGKAP';

export type Session = {
  workDate: string;
  checkInAt: Date;
  checkOutAt: Date | null;
};

const jakartaDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
});

/** Business date (YYYY-MM-DD) of an instant in Asia/Jakarta. */
export function workDate(instant: Date): string {
  return jakartaDate.format(instant);
}

export function status(row: Session | null, today: string): AttendanceStatus {
  if (!row) return 'BELUM_ABSEN';
  if (row.checkOutAt) return 'SELESAI';
  return row.workDate < today ? 'BELUM_LENGKAP' : 'SEDANG_BEKERJA';
}

export function durationSeconds(row: Session): number | null {
  if (!row.checkOutAt) return null;
  return Math.floor(
    (row.checkOutAt.getTime() - row.checkInAt.getTime()) / 1000,
  );
}
