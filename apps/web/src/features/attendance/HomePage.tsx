import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Camera } from 'lucide-react';
import type { AttendanceToday } from '@dexa/contracts';
import { api } from '../../lib/api';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { ErrorState } from '../../components/shared/ErrorState';
import { CameraCapture } from './camera/CameraCapture';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { wibDate, wibTime } from './wib';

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

function duration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return `${Math.floor(minutes / 60)} j ${minutes % 60} m`;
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
    <>
      <h1>Beranda</h1>
      <p className="mt-3 text-secondary">{wibDate(now)}</p>
      <p className="mt-1 text-4xl font-semibold tabular-nums">
        <time dateTime={now.toISOString()}>{wibTime(now)}</time>{' '}
        <span className="text-base font-medium text-secondary">WIB</span>
      </p>
      <div className="mt-8 max-w-xl">
        {today.isPending ? (
          <Skeleton />
        ) : today.isError ? (
          <ErrorState error={today.error} retry={() => void today.refetch()} />
        ) : (
          <section
            aria-labelledby="today-title"
            className="space-y-5 rounded-xl border border-border bg-surface p-6"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 id="today-title" className="text-lg font-semibold">
                Absensi hari ini
              </h2>
              <StatusBadge status={today.data.status} />
            </div>
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-secondary">Masuk</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">
                  {today.data.checkInAt
                    ? `${wibTime(today.data.checkInAt)} WIB`
                    : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-secondary">Pulang</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">
                  {today.data.checkOutAt
                    ? `${wibTime(today.data.checkOutAt)} WIB`
                    : '—'}
                </dd>
              </div>
              {today.data.durationSeconds !== null && (
                <div>
                  <dt className="text-secondary">Durasi</dt>
                  <dd className="mt-1 font-semibold">
                    {duration(today.data.durationSeconds)}
                  </dd>
                </div>
              )}
            </dl>
            {(today.data.status === 'BELUM_ABSEN' ||
              today.data.status === 'SEDANG_BEKERJA') && (
              <Button
                className="w-full"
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
          </section>
        )}
      </div>
      {capturing && (
        <CameraCapture action={capturing} onClose={() => setCapturing(null)} />
      )}
    </>
  );
}
