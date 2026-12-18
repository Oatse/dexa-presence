import type { AttendanceStatus, EmployeeStatus } from '@dexa/contracts';

const statuses: Record<
  AttendanceStatus | EmployeeStatus,
  { label: string; tone: string }
> = {
  ACTIVE: { label: 'Aktif', tone: 'bg-success-soft text-success-strong' },
  INACTIVE: { label: 'Nonaktif', tone: 'bg-neutral-soft text-neutral-strong' },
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

export function StatusBadge({
  status,
}: {
  status: AttendanceStatus | EmployeeStatus;
}) {
  const { label, tone } = statuses[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium before:size-1.5 before:rounded-full before:bg-current before:content-[''] ${tone}`}
    >
      {label}
    </span>
  );
}
