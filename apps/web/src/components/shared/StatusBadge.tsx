import type { AttendanceStatus } from '@dexa/contracts';

const statuses: Record<AttendanceStatus, { label: string; tone: string }> = {
  BELUM_ABSEN: {
    label: 'Belum Absen',
    tone: 'bg-neutral-soft text-neutral-strong',
  },
  SEDANG_BEKERJA: {
    label: 'Sedang Bekerja',
    tone: 'bg-info-soft text-info-strong',
  },
  SELESAI: {
    label: 'Selesai',
    tone: 'bg-success-soft text-success-strong',
  },
  BELUM_LENGKAP: {
    label: 'Belum Lengkap',
    tone: 'bg-warning-soft text-warning-strong',
  },
};

export function StatusBadge({ status }: { status: AttendanceStatus }) {
  const { label, tone } = statuses[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium before:size-1.5 before:rounded-full before:bg-current before:content-[''] ${tone}`}
    >
      {label}
    </span>
  );
}
