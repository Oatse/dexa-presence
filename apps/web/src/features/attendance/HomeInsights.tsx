import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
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
const officeShares = [
  ['Belum Absen', 'belumAbsen', statusMark.BELUM_ABSEN],
  ['Sedang Bekerja', 'sedangBekerja', statusMark.SEDANG_BEKERJA],
  ['Selesai', 'selesai', statusMark.SELESAI],
] as const;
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
  return (
    <Card
      aria-labelledby="personal-history-title"
      className={`bento-cell ${className}`}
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
        <div className="p-5 sm:p-6">
          <dl className="grid grid-cols-[1fr_1fr_1.2fr] divide-x divide-border">
            {[
              ['Hari selesai', String(completed.length)],
              [
                'Hari belum lengkap',
                String(
                  rows.filter((row) => row.status === 'BELUM_LENGKAP').length,
                ),
              ],
              ['Rata-rata durasi', attendanceDuration(average)],
            ].map(([label, value]) => (
              <div
                key={label}
                className="flex min-w-0 flex-col gap-1 px-3 first:pl-0 last:pr-0 sm:px-4"
              >
                <dt className="order-2 text-xs text-secondary">{label}</dt>
                <dd className="text-xl leading-8 font-semibold tracking-tight whitespace-nowrap tabular-nums sm:text-2xl">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </Card>
  );
}

export function RecentHistory({ className = '' }: { className?: string }) {
  const history = usePersonalHistory();
  const rows = history.data?.data ?? [];
  return (
    <Card
      aria-labelledby="recent-history-title"
      className={`bento-cell ${className}`}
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

export function OfficeToday({ className = '' }: { className?: string }) {
  const summary = useQuery({
    queryKey: ['monitoring', 'summary', '', ''],
    queryFn: ({ signal }) =>
      api<MonitoringSummary>('/monitoring/summary', { signal }),
    refetchOnWindowFocus: 'always',
  });
  return (
    <Card
      aria-labelledby="office-today-title"
      className={`bento-cell ${className}`}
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
          <dl className="grid grid-cols-4 divide-x divide-border">
            {(
              [
                ['Total karyawan', 'total', 'bg-neutral-800'],
                ['Belum Absen', 'belumAbsen', statusMark.BELUM_ABSEN],
                ['Sedang Bekerja', 'sedangBekerja', statusMark.SEDANG_BEKERJA],
                ['Selesai', 'selesai', statusMark.SELESAI],
              ] as const
            ).map(([label, key, tone]) => (
              <div
                key={key}
                className="flex min-w-0 flex-col gap-2 px-2 first:pl-0 last:pr-0 sm:px-3"
              >
                <dt className="order-2 text-[11px] text-secondary">
                  <span
                    aria-hidden="true"
                    className={`mr-1 inline-block size-1.5 rounded-full ${tone}`}
                  />
                  {label}
                </dt>
                <dd className="text-2xl font-semibold tabular-nums">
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
