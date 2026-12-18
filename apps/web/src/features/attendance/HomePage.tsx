import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Camera } from 'lucide-react';
import type { AttendanceStatus, AttendanceToday } from '@dexa/contracts';
import { api } from '../../lib/api';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { ErrorState } from '../../components/shared/ErrorState';
import { CameraCapture } from './camera/CameraCapture';
import { wibDate, wibTime } from './wib';

const statusLabel: Record<AttendanceStatus, string> = {
  BELUM_ABSEN: 'Belum Absen',
  SEDANG_BEKERJA: 'Sedang Bekerja',
  SELESAI: 'Selesai',
  BELUM_LENGKAP: 'Belum Lengkap',
};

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
  return `${Math.floor(minutes / 60)} jam ${minutes % 60} menit`;
}

export function HomePage() {
  const now = useMinuteClock();
  const [capturing, setCapturing] = useState(false);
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
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${today.data.status === 'SEDANG_BEKERJA' ? 'bg-primary-soft text-primary' : 'bg-canvas text-secondary'}`}
              >
                {statusLabel[today.data.status]}
              </span>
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
            {today.data.status === 'BELUM_ABSEN' && (
              <Button className="w-full" onClick={() => setCapturing(true)}>
                <Camera size={18} aria-hidden="true" />
                Absen Masuk
              </Button>
            )}
          </section>
        )}
      </div>
      {capturing && <CameraCapture onClose={() => setCapturing(false)} />}
    </>
  );
}
