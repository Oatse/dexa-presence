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

type Evidence = { type: 'CHECK_IN' | 'CHECK_OUT'; deletedAt: Date | null };

/** Splits stored evidence into photos still available and photos removed by retention. */
export function evidenceTypes(evidences: Evidence[]) {
  return {
    evidence: evidences.filter((e) => !e.deletedAt).map((e) => e.type),
    expiredEvidence: evidences.filter((e) => e.deletedAt).map((e) => e.type),
  };
}
