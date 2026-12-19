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
import { attendanceDuration, wibDate, wibTime } from './wib';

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
  const blocked =
    today.isPending || today.isError || today.isFetching || capturing !== null;
  return (
    <div>
      <PageHeader
        title="Beranda"
        subtitle={wibDate(now)}
        actions={
          <p className="text-3xl font-semibold tracking-tight tabular-nums">
            <time dateTime={now.toISOString()}>{wibTime(now)}</time>{' '}
            <span className="text-sm font-medium tracking-normal text-secondary">
              WIB
            </span>
          </p>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Card aria-labelledby="today-title" className="bento-cell lg:order-1">
          <div className="bento-header">
            <h2 id="today-title">Absensi hari ini</h2>
            {today.data && <StatusBadge status={today.data.status} />}
          </div>
          <div className="flex flex-1 flex-col p-5 sm:p-6">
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
              <dl className="flex divide-x divide-border">
                {[
                  [
                    'Masuk',
                    today.data.checkInAt
                      ? `${wibTime(today.data.checkInAt)} WIB`
                      : '—',
                  ],
                  [
                    'Pulang',
                    today.data.checkOutAt
                      ? `${wibTime(today.data.checkOutAt)} WIB`
                      : '—',
                  ],
                  ...(today.data.durationSeconds === null
                    ? []
                    : [
                        [
                          'Durasi',
                          attendanceDuration(today.data.durationSeconds),
                        ],
                      ]),
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="min-w-0 flex-1 px-3 py-2 first:pl-0 sm:px-4"
                  >
                    <dt className="text-xs text-secondary">{label}</dt>
                    <dd className="mt-1 font-semibold tabular-nums sm:text-lg">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="mt-auto pt-6">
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
                    today.data?.status === 'BELUM_ABSEN'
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
              {today.data?.status === 'BELUM_ABSEN' && (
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
        <PersonalHistory
          className={session?.role === 'HR_ADMIN' ? '' : 'lg:col-span-2'}
        />
        <RecentHistory />
        {session?.role === 'HR_ADMIN' && <OfficeToday />}
      </div>
      {capturing && (
        <CameraCapture action={capturing} onClose={() => setCapturing(null)} />
      )}
    </div>
  );
}
