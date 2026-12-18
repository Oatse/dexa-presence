import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Camera } from 'lucide-react';
import type { AttendanceToday } from '@dexa/contracts';
import { api } from '../../lib/api';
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
  const [capturing, setCapturing] = useState<'check-in' | 'check-out' | null>(
    null,
  );
  const today = useQuery({
    queryKey: ['attendance', 'today'],
    queryFn: ({ signal }) =>
      api<AttendanceToday>('/attendances/me/today', { signal }),
    refetchOnWindowFocus: 'always',
  });
  return (
    <div className="max-w-2xl">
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
      {today.isPending ? (
        <Card>
          <Skeleton />
        </Card>
      ) : today.isError ? (
        <ErrorState error={today.error} retry={() => void today.refetch()} />
      ) : (
        <Card aria-labelledby="today-title" className="p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 id="today-title" className="text-base font-semibold">
              Absensi hari ini
            </h2>
            <StatusBadge status={today.data.status} />
          </div>
          <dl className="mt-5 flex divide-x divide-divider rounded-xl border border-divider">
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
                : [['Durasi', attendanceDuration(today.data.durationSeconds)]]),
            ].map(([label, value]) => (
              <div key={label} className="min-w-0 flex-1 px-3 py-3 sm:px-4">
                <dt className="text-xs text-secondary">{label}</dt>
                <dd className="mt-1 font-semibold whitespace-nowrap tabular-nums sm:text-lg">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {(today.data.status === 'BELUM_ABSEN' ||
            today.data.status === 'SEDANG_BEKERJA') && (
            <Button
              className="mt-5 w-full"
              onClick={() =>
                setCapturing(
                  today.data.status === 'BELUM_ABSEN'
                    ? 'check-in'
                    : 'check-out',
                )
              }
            >
              <Camera size={18} aria-hidden="true" />
              {today.data.status === 'BELUM_ABSEN'
                ? 'Absen Masuk'
                : 'Absen Pulang'}
            </Button>
          )}
        </Card>
      )}
      {capturing && (
        <CameraCapture action={capturing} onClose={() => setCapturing(null)} />
      )}
    </div>
  );
}
