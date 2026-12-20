import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Camera, Check } from 'lucide-react';
import type { AttendanceToday } from '@dexa/contracts';
import { api } from '../../lib/api';
import { useSession } from '../../app/session';
import { PersonalHistory, RecentHistory, OfficeToday } from './HomeInsights';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { PageHeader } from '../../components/shared/PageHeader';
import { ErrorState } from '../../components/shared/ErrorState';
import { CameraCapture } from './camera/CameraCapture';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { attendanceDuration, wibDate, wibTime, wibWorkDate } from './wib';

function useMinuteClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setTimeout(
      () => setNow(new Date()),
      60_000 - (now.getTime() % 60_000),
    );
    return () => clearTimeout(timer);
  }, [now]);
  return now;
}

export function HomePage() {
  const now = useMinuteClock();
  const { data: session } = useSession();
  const [capturing, setCapturing] = useState<'check-in' | 'check-out' | null>(
    null,
  );
  const today = useQuery({
    queryKey: ['attendance', 'today'],
    queryFn: ({ signal }) =>
      api<AttendanceToday>('/attendances/me/today', { signal }),
    refetchOnWindowFocus: 'always',
  });
  // The server rejects attendance before the join date; say so before the camera opens.
  const notJoined =
    !!session && !!today.data && today.data.workDate < session.joinDate;
  const blocked =
    today.isPending ||
    today.isError ||
    today.isFetching ||
    capturing !== null ||
    notJoined;
  const status = today.data?.status;
  const worked =
    status === 'SEDANG_BEKERJA' && today.data?.checkInAt
      ? [
          'Sudah bekerja',
          attendanceDuration(
            Math.max(
              0,
              (now.getTime() - Date.parse(today.data.checkInAt)) / 1000,
            ),
          ),
        ]
      : status === 'SELESAI'
        ? ['Total', attendanceDuration(today.data?.durationSeconds ?? null)]
        : null;
  return (
    <div>
      <PageHeader title="Beranda" subtitle={wibDate(now)} />
      {/* Bento rows of 3:2 and 2:3: the action card and the office summary carry the most weight. */}
      <div className="grid gap-4 lg:grid-cols-5">
        <Card
          aria-labelledby="today-title"
          className="bento-cell lg:col-span-3"
        >
          <div className="bento-header">
            <h2 id="today-title">Absensi hari ini</h2>
            {today.data && <StatusBadge status={today.data.status} />}
          </div>
          <div className="flex flex-col p-5 sm:p-6">
            <p className="flex items-baseline gap-2">
              <time
                dateTime={now.toISOString()}
                className="text-6xl font-semibold tracking-tight tabular-nums"
              >
                {wibTime(now)}
              </time>
              <span className="text-sm font-medium text-secondary">WIB</span>
            </p>
            {worked && (
              <p className="mt-1 text-sm text-secondary">
                {worked[0]}{' '}
                <span className="font-semibold text-text tabular-nums">
                  {worked[1]}
                </span>
              </p>
            )}
            {today.isPending ? (
              <div aria-label="Memuat absensi hari ini">
                <Skeleton />
              </div>
            ) : today.isError ? (
              <ErrorState
                error={today.error}
                retry={() => void today.refetch()}
              />
            ) : (
              <dl className="mt-6 grid grid-cols-2 divide-x divide-border">
                {(
                  [
                    ['Masuk', today.data.checkInAt],
                    ['Pulang', today.data.checkOutAt],
                  ] as const
                ).map(([label, instant]) => (
                  <div
                    key={label}
                    className="min-w-0 px-4 first:pl-0 last:pr-0"
                  >
                    <dt className="text-xs text-secondary">{label}</dt>
                    <dd className="mt-1 font-semibold tabular-nums sm:text-lg">
                      {instant ? `${wibTime(instant)} WIB` : '—'}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="mt-6">
              <div className="grid grid-cols-2 gap-3">
                <Button
                  variant={
                    today.data?.status === 'BELUM_ABSEN'
                      ? 'primary'
                      : 'secondary'
                  }
                  className="px-2"
                  disabled={blocked || today.data?.status !== 'BELUM_ABSEN'}
                  aria-describedby={
                    today.data?.checkInAt ? 'check-in-done' : undefined
                  }
                  onClick={() => setCapturing('check-in')}
                >
                  {today.data?.checkInAt ? (
                    <Check size={18} aria-hidden="true" />
                  ) : (
                    <Camera size={18} aria-hidden="true" />
                  )}
                  Absen Masuk
                </Button>
                <Button
                  variant={
                    today.data?.status === 'SEDANG_BEKERJA'
                      ? 'primary'
                      : 'secondary'
                  }
                  className="px-2"
                  disabled={blocked || today.data?.status !== 'SEDANG_BEKERJA'}
                  aria-describedby={
                    today.data?.status === 'BELUM_ABSEN' && !notJoined
                      ? 'check-out-reason'
                      : undefined
                  }
                  onClick={() => setCapturing('check-out')}
                >
                  {today.data?.checkOutAt ? (
                    <Check size={18} aria-hidden="true" />
                  ) : (
                    <Camera size={18} aria-hidden="true" />
                  )}
                  Absen Pulang
                </Button>
              </div>
              {notJoined && (
                <p className="mt-2 text-sm text-secondary">
                  Absensi dimulai pada tanggal bergabung,{' '}
                  {wibWorkDate(session.joinDate)}.
                </p>
              )}
              {today.data?.status === 'BELUM_ABSEN' && !notJoined && (
                <p
                  id="check-out-reason"
                  className="mt-2 text-right text-xs text-secondary"
                >
                  Absen masuk dulu
                </p>
              )}
              {today.data?.checkInAt && (
                <p id="check-in-done" className="mt-2 text-xs text-secondary">
                  Absen masuk sudah tercatat.
                </p>
              )}
              {today.data?.status === 'SELESAI' && (
                <p className="mt-2 text-sm text-secondary">
                  Absensi hari ini selesai.
                </p>
              )}
            </div>
          </div>
        </Card>
        <RecentHistory className="lg:col-span-2" />
        {session?.role === 'HR_ADMIN' ? (
          <>
            <PersonalHistory className="lg:col-span-2" />
            <OfficeToday className="lg:col-span-3" />
          </>
        ) : (
          <PersonalHistory className="lg:col-span-5" />
        )}
      </div>
      {capturing && (
        <CameraCapture action={capturing} onClose={() => setCapturing(null)} />
      )}
    </div>
  );
}
