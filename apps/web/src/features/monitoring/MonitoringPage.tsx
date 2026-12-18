import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import type {
  MonitoringTodayResponse,
  MonitoringTodayRow,
} from '@dexa/contracts';
import { api } from '../../lib/api';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { ErrorState } from '../../components/shared/ErrorState';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { wibDate, wibTime } from '../attendance/wib';
import { EvidenceViewer } from '../../components/shared/EvidenceViewer';

const time = (value: string | null) => (value ? `${wibTime(value)} WIB` : '—');

export function MonitoringPage() {
  const [params, setParams] = useSearchParams();
  const value = Number(params.get('halaman') ?? 1);
  const page = Number.isSafeInteger(value) && value > 0 ? value : 1;
  const [selected, setSelected] = useState<{
    row: MonitoringTodayRow;
    type: 'CHECK_IN' | 'CHECK_OUT';
  }>();
  const today = useQuery({
    queryKey: ['monitoring', 'today', page],
    queryFn: ({ signal }) =>
      api<MonitoringTodayResponse>(`/monitoring/today?page=${page}&limit=10`, {
        signal,
      }),
    refetchOnWindowFocus: 'always',
  });
  const photo = (row: MonitoringTodayRow) =>
    row.evidence.length ? (
      <div className="flex flex-wrap gap-2">
        {row.evidence.map((type) => (
          <Button
            key={type}
            variant="secondary"
            onClick={() => setSelected({ row, type })}
          >
            {type === 'CHECK_IN' ? 'Foto masuk' : 'Foto pulang'}
          </Button>
        ))}
      </div>
    ) : (
      '—'
    );
  function navigate(next: number) {
    setParams((previous) => {
      const updated = new URLSearchParams(previous);
      updated.set('halaman', String(next));
      return updated;
    });
  }
  return (
    <>
      <h1>Monitoring</h1>
      <p className="mt-3 text-secondary">
        {wibDate(
          today.data
            ? new Date(`${today.data.workDate}T00:00:00+07:00`)
            : new Date(),
        )}
      </p>
      <div className="mt-8">
        {today.isPending ? (
          <Skeleton />
        ) : today.isError ? (
          <ErrorState error={today.error} retry={() => void today.refetch()} />
        ) : (
          <>
            {today.data.data.length === 0 ? (
              <p>Belum ada karyawan pada halaman ini.</p>
            ) : (
              <>
                <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface md:block">
                  <table className="w-full text-left text-sm">
                    <caption className="sr-only">
                      Absensi karyawan hari ini
                    </caption>
                    <thead>
                      <tr>
                        {[
                          'NIK',
                          'Nama',
                          'Departemen',
                          'Status',
                          'Masuk',
                          'Pulang',
                          'Foto',
                        ].map((title) => (
                          <th
                            key={title}
                            scope="col"
                            className="border-b border-border p-4"
                          >
                            {title}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {today.data.data.map((row) => (
                        <tr key={row.employeeId}>
                          <td className="p-4">{row.nik}</td>
                          <th scope="row" className="p-4 font-medium">
                            {row.fullName}
                          </th>
                          <td className="p-4">{row.department}</td>
                          <td className="p-4">
                            <StatusBadge status={row.status} />
                          </td>
                          <td className="whitespace-nowrap p-4 tabular-nums">
                            {time(row.checkInAt)}
                          </td>
                          <td className="whitespace-nowrap p-4 tabular-nums">
                            {time(row.checkOutAt)}
                          </td>
                          <td className="p-4">{photo(row)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="space-y-4 md:hidden">
                  {today.data.data.map((row) => (
                    <article
                      key={row.employeeId}
                      aria-label={row.fullName}
                      className="space-y-3 rounded-xl border border-border bg-surface p-4"
                    >
                      <h2 className="font-semibold">{row.fullName}</h2>
                      <p className="text-sm text-secondary">
                        {row.nik} · {row.department}
                      </p>
                      <StatusBadge status={row.status} />
                      <dl className="grid grid-cols-2 gap-4 text-sm">
                        <div>
                          <dt>Masuk</dt>
                          <dd>{time(row.checkInAt)}</dd>
                        </div>
                        <div>
                          <dt>Pulang</dt>
                          <dd>{time(row.checkOutAt)}</dd>
                        </div>
                      </dl>
                      {photo(row)}
                    </article>
                  ))}
                </div>
              </>
            )}
            <nav
              aria-label="Halaman monitoring"
              className="mt-6 flex flex-wrap items-center justify-between gap-3"
            >
              <Button
                variant="secondary"
                disabled={page <= 1}
                onClick={() => navigate(page - 1)}
              >
                Sebelumnya
              </Button>
              <p className="order-first w-full text-center text-sm sm:order-none sm:w-auto">
                Halaman {page} dari {Math.max(1, today.data.meta.totalPages)}
              </p>
              <Button
                variant="secondary"
                disabled={page >= today.data.meta.totalPages}
                onClick={() => navigate(page + 1)}
              >
                Berikutnya
              </Button>
            </nav>
          </>
        )}
      </div>
      {selected && (
        <EvidenceViewer
          key={`${selected.row.attendanceId}-${selected.type}`}
          attendanceId={selected.row.attendanceId!}
          type={selected.type}
          title="Foto absensi"
          caption={`${selected.row.fullName} · ${selected.type === 'CHECK_IN' ? 'Masuk' : 'Pulang'} ${time(selected.type === 'CHECK_IN' ? selected.row.checkInAt : selected.row.checkOutAt)} · ${wibDate(new Date(selected.row.checkInAt!))}`}
          onClose={() => setSelected(undefined)}
        />
      )}
    </>
  );
}
