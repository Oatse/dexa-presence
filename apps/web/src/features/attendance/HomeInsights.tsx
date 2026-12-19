import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { CircleAlert, CircleCheck, Clock } from 'lucide-react';
import type {
  AttendanceHistoryResponse,
  AttendanceStatus,
  MonitoringSummary,
} from '@dexa/contracts';
import { api } from '../../lib/api';
import { ErrorState } from '../../components/shared/ErrorState';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { Card } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { attendanceDuration, wibTime, wibWorkDate } from './wib';

// Graphic marks only; the status is always also given in text.
const statusMark: Record<AttendanceStatus, string> = {
  BELUM_ABSEN: 'bg-neutral',
  SEDANG_BEKERJA: 'bg-info',
  SELESAI: 'bg-success',
  BELUM_LENGKAP: 'bg-warning',
};
const stripLegend = [
  ['Selesai', statusMark.SELESAI],
  ['Belum Lengkap', statusMark.BELUM_LENGKAP],
  ['Sedang Bekerja', statusMark.SEDANG_BEKERJA],
  ['Tidak ada catatan', 'bg-neutral-soft ring-1 ring-inset ring-border-strong'],
] as const;
const statusLabel: Record<AttendanceStatus, string> = {
  BELUM_ABSEN: 'Belum Absen',
  SEDANG_BEKERJA: 'Sedang Bekerja',
  SELESAI: 'Selesai',
  BELUM_LENGKAP: 'Belum Lengkap',
};
const officeShares = [
  ['Belum Absen', 'belumAbsen', statusMark.BELUM_ABSEN],
  ['Sedang Bekerja', 'sedangBekerja', statusMark.SEDANG_BEKERJA],
  ['Selesai', 'selesai', statusMark.SELESAI],
] as const;
const shortDate = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
});

/** Every work date in the range, oldest first. */
function rangeDays({ from, to }: { from: string; to: string }) {
  const days: string[] = [];
  for (
    const day = new Date(`${from}T00:00:00Z`);
    day <= new Date(`${to}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() + 1)
  )
    days.push(day.toISOString().slice(0, 10));
  return days;
}

function usePersonalHistory() {
  return useQuery({
    queryKey: ['attendance', 'history', 'dashboard'],
    // One record per day: 100 covers the API's default 30-day range.
    queryFn: ({ signal }) =>
      api<AttendanceHistoryResponse>('/attendances/me?limit=100', { signal }),
    refetchOnWindowFocus: 'always',
  });
}

export function PersonalHistory({ className = '' }: { className?: string }) {
  const history = usePersonalHistory();
  const rows = history.data?.data ?? [];
  const completed = rows.filter((row) => row.status === 'SELESAI');
  const durations = completed.flatMap((row) =>
    row.durationSeconds === null ? [] : [row.durationSeconds],
  );
  const average = durations.length
    ? durations.reduce((sum, duration) => sum + duration, 0) / durations.length
    : null;
  const byDate = new Map(rows.map((row) => [row.workDate, row.status]));
  const days = history.data ? rangeDays(history.data.range) : [];
  return (
    <Card
      aria-labelledby="personal-history-title"
      className={`bento-cell @container lg:order-3 ${className}`}
    >
      <div className="bento-header">
        <h2 id="personal-history-title">30 hari terakhir</h2>
      </div>
      {history.isPending ? (
        <div aria-label="Memuat riwayat pribadi" className="p-5 sm:p-6">
          <Skeleton />
        </div>
      ) : history.isError ? (
        <div className="p-5 sm:p-6">
          <ErrorState
            attendance
            error={history.error}
            retry={() => void history.refetch()}
          />
        </div>
      ) : (
        <div className="grid flex-1 content-start gap-6 p-5 sm:p-6 @3xl:grid-cols-2 @3xl:items-center">
          <dl className="grid grid-cols-3 gap-2 sm:gap-3">
            {(
              [
                [
                  'Hari selesai',
                  String(completed.length),
                  CircleCheck,
                  'bg-success-soft text-success-strong',
                ],
                [
                  'Hari belum lengkap',
                  String(
                    rows.filter((row) => row.status === 'BELUM_LENGKAP').length,
                  ),
                  CircleAlert,
                  'bg-warning-soft text-warning-strong',
                ],
                [
                  'Rata-rata durasi',
                  attendanceDuration(average),
                  Clock,
                  'bg-info-soft text-info-strong',
                ],
              ] as const
            ).map(([label, value, Icon, tone]) => (
              <div
                key={label}
                className={`flex min-w-0 flex-col rounded-xl p-3 sm:p-4 @3xl:py-3 ${tone}`}
              >
                <dt className="flex flex-col items-start gap-3 text-xs font-medium @3xl:flex-row @3xl:items-center @3xl:gap-2">
                  <span className="grid size-8 place-items-center rounded-lg bg-surface shadow-xs">
                    <Icon size={16} aria-hidden="true" />
                  </span>
                  {label}
                </dt>
                <dd className="mt-auto pt-1 text-lg font-semibold whitespace-nowrap text-text tabular-nums sm:text-xl">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          <div className="min-w-0">
            <p className="text-xs font-medium text-secondary">Riwayat harian</p>
            <ol
              aria-label="Status harian 30 hari terakhir"
              className="mt-2.5 grid grid-cols-[repeat(15,minmax(0,1fr))] gap-1 sm:grid-cols-[repeat(30,minmax(0,1fr))] sm:gap-[3px]"
            >
              {days.map((day) => {
                const status = byDate.get(day);
                const name = `${wibWorkDate(day)}: ${status ? statusLabel[status] : 'Tidak ada catatan'}`;
                return (
                  <li
                    key={day}
                    title={name}
                    className={`aspect-square rounded-[4px] ${status ? statusMark[status] : stripLegend[3][1]}`}
                  >
                    <span className="sr-only">{name}</span>
                  </li>
                );
              })}
            </ol>
            {days.length > 0 && (
              <p
                aria-hidden="true"
                className="mt-2 flex justify-between text-[11px] text-muted"
              >
                <span>{shortDate.format(new Date(days[0]!))}</span>
                <span>{shortDate.format(new Date(days.at(-1)!))}</span>
              </p>
            )}
            <ul
              aria-hidden="true"
              className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-secondary"
            >
              {stripLegend.map(([label, mark]) => (
                <li key={label} className="flex items-center gap-1.5">
                  <span className={`size-2.5 rounded-[3px] ${mark}`} />
                  {label}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Card>
  );
}

export function RecentHistory() {
  const history = usePersonalHistory();
  const rows = history.data?.data ?? [];
  return (
    <Card
      aria-labelledby="recent-history-title"
      className="bento-cell lg:order-2"
    >
      <div className="bento-header">
        <h2 id="recent-history-title">Riwayat terbaru</h2>
        <Link
          className="inline-flex min-h-11 items-center text-sm text-secondary underline underline-offset-4 hover:text-text"
          to="/riwayat"
        >
          Lihat semua
        </Link>
      </div>
      {history.isPending ? (
        <div aria-label="Memuat riwayat terbaru" className="p-5 sm:p-6">
          <Skeleton />
        </div>
      ) : history.isError ? (
        <div className="p-5 sm:p-6">
          <ErrorState
            attendance
            error={history.error}
            retry={() => void history.refetch()}
          />
        </div>
      ) : rows.length ? (
        <ul className="divide-y divide-divider">
          {rows.slice(0, 5).map((row) => (
            <li
              key={row.attendanceId}
              className="flex items-center gap-3 px-5 py-2.5 sm:px-6"
            >
              <span
                aria-hidden="true"
                className={`h-9 w-1 shrink-0 rounded-full ${statusMark[row.status]}`}
              />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium">
                  {wibWorkDate(row.workDate)}
                </p>
                <p className="mt-1 text-xs text-secondary tabular-nums">
                  {row.checkOutAt
                    ? `${wibTime(row.checkInAt)} – ${wibTime(row.checkOutAt)} WIB · ${attendanceDuration(row.durationSeconds)}`
                    : `Masuk ${wibTime(row.checkInAt)} WIB`}
                </p>
              </div>
              <StatusBadge status={row.status} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="p-5 text-sm text-secondary sm:p-6">
          Belum ada absensi dalam 30 hari terakhir.
        </p>
      )}
    </Card>
  );
}

export function OfficeToday() {
  const summary = useQuery({
    queryKey: ['monitoring', 'summary', '', ''],
    queryFn: ({ signal }) =>
      api<MonitoringSummary>('/monitoring/summary', { signal }),
    refetchOnWindowFocus: 'always',
  });
  return (
    <Card
      aria-labelledby="office-today-title"
      className="bento-cell lg:order-4"
    >
      <div className="bento-header">
        <h2 id="office-today-title">Hari ini di kantor</h2>
        <Link
          to="/monitoring"
          className="inline-flex min-h-11 items-center text-sm text-secondary underline underline-offset-4 hover:text-text"
        >
          Monitoring
        </Link>
      </div>
      {summary.isPending ? (
        <div aria-label="Memuat ringkasan kantor" className="p-5 sm:p-6">
          <Skeleton />
        </div>
      ) : summary.isError ? (
        <div className="p-5 sm:p-6">
          <ErrorState
            attendance
            error={summary.error}
            retry={() => void summary.refetch()}
          />
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-5 p-5 sm:p-6">
          <dl className="grid grid-cols-2 gap-2 sm:gap-3">
            {(
              [
                ['Total karyawan', 'total', 'border border-border bg-subtle'],
                ['Belum Absen', 'belumAbsen', 'bg-neutral-soft'],
                ['Sedang Bekerja', 'sedangBekerja', 'bg-info-soft'],
                ['Selesai', 'selesai', 'bg-success-soft'],
              ] as const
            ).map(([label, key, tone]) => (
              <div key={key} className={`min-w-0 rounded-xl px-4 py-3 ${tone}`}>
                <dt className="text-xs text-secondary">{label}</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums">
                  {summary.data[key]}
                </dd>
              </div>
            ))}
          </dl>
          {summary.data.total > 0 && (
            <div>
              <div
                aria-hidden="true"
                className="flex h-2 gap-0.5 overflow-hidden rounded-full"
              >
                {officeShares
                  .filter(([, key]) => summary.data[key] > 0)
                  .map(([, key, mark]) => (
                    <span
                      key={key}
                      className={mark}
                      style={{
                        width: `${(summary.data[key] / summary.data.total) * 100}%`,
                      }}
                    />
                  ))}
              </div>
              <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-secondary">
                {officeShares.map(([label, key, mark]) => (
                  <li key={key} className="flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className={`size-2 rounded-full ${mark}`}
                    />
                    {`${label} ${Math.round((summary.data[key] / summary.data.total) * 100)}%`}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
