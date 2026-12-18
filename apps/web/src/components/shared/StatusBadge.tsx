import type { AttendanceStatus } from '@dexa/contracts';

const statusLabel: Record<AttendanceStatus, string> = {
  BELUM_ABSEN: 'Belum Absen',
  SEDANG_BEKERJA: 'Sedang Bekerja',
  SELESAI: 'Selesai',
  BELUM_LENGKAP: 'Belum Lengkap',
};

export function StatusBadge({ status }: { status: AttendanceStatus }) {
  return (
    <span
      className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${status === 'SEDANG_BEKERJA' ? 'bg-primary-soft text-primary' : 'bg-canvas text-secondary'}`}
    >
      {statusLabel[status]}
    </span>
  );
}
