import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type {
  AttendanceHistoryResponse,
  MonitoringSummary,
} from '@dexa/contracts';
import { api } from '../../lib/api';
import { ErrorState } from '../../components/shared/ErrorState';
import { StatusBadge } from '../../components/shared/StatusBadge';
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

export function PersonalHistory() {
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
    <section aria-labelledby="personal-history-title" className="mt-8">
      <h2 id="personal-history-title" className="text-sm font-semibold">
        30 hari terakhir
      </h2>
      {history.isPending ? (
        <div aria-label="Memuat riwayat pribadi" className="mt-4">
          <Skeleton />
        </div>
      ) : history.isError ? (
        <div className="mt-4">
          <ErrorState
            attendance
            error={history.error}
            retry={() => void history.refetch()}
          />
        </div>
      ) : (
        <dl className="mt-4 grid grid-cols-3 divide-x divide-divider border-y border-divider py-4">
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
            <div key={label} className="px-3 first:pl-0 sm:px-5">
              <dt className="text-xs text-secondary">{label}</dt>
              <dd className="mt-2 text-lg font-semibold tabular-nums sm:text-xl">
                {value}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

export function RecentHistory() {
  const history = usePersonalHistory();
  const rows = history.data?.data ?? [];
  return (
    <section aria-labelledby="recent-history-title">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 id="recent-history-title" className="text-sm font-semibold">
          Riwayat terbaru
        </h2>
        <Link
          className="inline-flex min-h-11 items-center text-sm text-secondary underline underline-offset-4 hover:text-text"
          to="/riwayat"
        >
          Lihat semua
        </Link>
      </div>
      {history.isPending ? (
        <div aria-label="Memuat riwayat terbaru" className="mt-4">
          <Skeleton />
        </div>
      ) : history.isError ? (
        <ErrorState
          attendance
          error={history.error}
          retry={() => void history.refetch()}
        />
      ) : rows.length ? (
        <ul className="divide-y divide-divider">
          {rows.slice(0, 5).map((row) => (
            <li
              key={row.attendanceId}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3"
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
        <p className="py-4 text-sm text-secondary">
          Belum ada absensi dalam 30 hari terakhir.
        </p>
      )}
    </section>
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
    <section
      aria-labelledby="office-today-title"
      className="mt-8 border-t border-divider pt-6"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="office-today-title" className="text-sm font-semibold">
          Hari ini di kantor
        </h2>
        <Link
          to="/monitoring"
          className="inline-flex min-h-11 items-center text-sm text-secondary underline underline-offset-4 hover:text-text"
        >
          Monitoring
        </Link>
      </div>
      {summary.isPending ? (
        <div aria-label="Memuat ringkasan kantor" className="mt-4">
          <Skeleton />
        </div>
      ) : summary.isError ? (
        <ErrorState
          attendance
          error={summary.error}
          retry={() => void summary.refetch()}
        />
      ) : (
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4 lg:grid-cols-2">
          {(
            [
              ['Total karyawan', 'total'],
              ['Belum Absen', 'belumAbsen'],
              ['Sedang Bekerja', 'sedangBekerja'],
              ['Selesai', 'selesai'],
            ] as const
          ).map(([label, key]) => (
            <div key={key} className="min-w-0">
              <dt className="text-xs text-secondary">{label}</dt>
              <dd className="mt-2 text-xl font-semibold tabular-nums">
                {summary.data[key]}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
