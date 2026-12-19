import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type {
  AttendanceHistoryResponse,
  MonitoringSummary,
} from '@dexa/contracts';
import { api } from '../../lib/api';
import { ErrorState } from '../../components/shared/ErrorState';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { Card } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { attendanceDuration, wibWorkDate } from './wib';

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
      className={`bento-cell lg:order-3 ${className}`}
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
        <dl className="grid flex-1 grid-cols-3 divide-x divide-border">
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
            <div key={label} className="min-w-0 px-3 py-6 sm:px-5">
              <dt className="min-h-8 text-xs text-secondary sm:min-h-4">
                {label}
              </dt>
              <dd className="mt-2 text-lg font-semibold tabular-nums sm:text-xl">
                {value}
              </dd>
            </div>
          ))}
        </dl>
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
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3 sm:px-6"
            >
              <div className="min-w-0">
                <p className="text-[13px] font-medium">
                  {wibWorkDate(row.workDate)}
                </p>
                <p className="mt-1 text-xs text-secondary tabular-nums">
                  Durasi {attendanceDuration(row.durationSeconds)}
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
        <dl className="grid flex-1 grid-cols-2">
          {(
            [
              ['Total karyawan', 'total'],
              ['Belum Absen', 'belumAbsen'],
              ['Sedang Bekerja', 'sedangBekerja'],
              ['Selesai', 'selesai'],
            ] as const
          ).map(([label, key]) => (
            <div
              key={key}
              className="min-w-0 border-border px-5 py-5 odd:border-r [&:nth-child(n+3)]:border-t sm:px-6"
            >
              <dt className="text-xs text-secondary">{label}</dt>
              <dd className="mt-2 text-xl font-semibold tabular-nums">
                {summary.data[key]}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </Card>
  );
}
