import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import type {
  AttendanceHistoryItem,
  AttendanceHistoryResponse,
} from '@dexa/contracts';
import { api } from '../../lib/api';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Skeleton } from '../../components/ui/skeleton';
import { ErrorState } from '../../components/shared/ErrorState';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { EvidenceViewer } from '../../components/shared/EvidenceViewer';
import { attendanceDuration, wibTime, wibWorkDate } from './wib';

const time = (value: string | null) => (value ? `${wibTime(value)} WIB` : '—');

export function HistoryPage() {
  const [params, setParams] = useSearchParams();
  const value = Number(params.get('halaman') ?? 1);
  const page = Number.isSafeInteger(value) && value > 0 ? value : 1;
  const from = params.get('dari');
  const to = params.get('sampai');
  const [selected, setSelected] = useState<{
    row: AttendanceHistoryItem;
    type: 'CHECK_IN' | 'CHECK_OUT';
  }>();
  const history = useQuery({
    queryKey: ['attendance', 'history', page, from, to],
    queryFn: ({ signal }) => {
      const query = new URLSearchParams({ page: String(page), limit: '10' });
      if (from !== null) query.set('from', from);
      if (to !== null) query.set('to', to);
      return api<AttendanceHistoryResponse>(`/attendances/me?${query}`, {
        signal,
      });
    },
    refetchOnWindowFocus: 'always',
  });
  const photo = (row: AttendanceHistoryItem) =>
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
      <span>Foto tidak tersedia.</span>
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
      <h1>Riwayat Absensi</h1>
      <form
        key={`${from}-${to}-${history.data?.range.from}-${history.data?.range.to}`}
        className="mt-6 flex flex-wrap items-end gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          setParams((previous) => {
            const updated = new URLSearchParams(previous);
            for (const name of ['dari', 'sampai']) {
              const date = form.get(name);
              if (typeof date === 'string' && date) updated.set(name, date);
              else updated.delete(name);
            }
            updated.delete('halaman');
            return updated;
          });
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="history-from">Dari</Label>
          <Input
            id="history-from"
            name="dari"
            type="date"
            defaultValue={from ?? history.data?.range.from ?? ''}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="history-to">Sampai</Label>
          <Input
            id="history-to"
            name="sampai"
            type="date"
            defaultValue={to ?? history.data?.range.to ?? ''}
          />
        </div>
        <Button type="submit">Terapkan</Button>
      </form>
      <div className="mt-8">
        {history.isPending ? (
          <Skeleton />
        ) : history.isError ? (
          <ErrorState
            error={history.error}
            retry={() => void history.refetch()}
          />
        ) : (
          <>
            {history.data.data.length === 0 ? (
              <p>Belum ada absensi pada rentang ini.</p>
            ) : (
              <>
                <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface md:block">
                  <table className="w-full text-left text-sm">
                    <caption className="sr-only">
                      Riwayat absensi pribadi
                    </caption>
                    <thead>
                      <tr>
                        {[
                          'Tanggal',
                          'Status',
                          'Masuk',
                          'Pulang',
                          'Durasi',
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
                      {history.data.data.map((row) => (
                        <tr key={row.attendanceId}>
                          <th scope="row" className="p-4 font-medium">
                            {wibWorkDate(row.workDate)}
                          </th>
                          <td className="p-4">
                            <StatusBadge status={row.status} />
                          </td>
                          <td className="whitespace-nowrap p-4">
                            {time(row.checkInAt)}
                          </td>
                          <td className="whitespace-nowrap p-4">
                            {time(row.checkOutAt)}
                          </td>
                          <td className="whitespace-nowrap p-4">
                            {attendanceDuration(row.durationSeconds)}
                          </td>
                          <td className="p-4">{photo(row)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="space-y-4 md:hidden">
                  {history.data.data.map((row) => (
                    <article
                      key={row.attendanceId}
                      aria-label={wibWorkDate(row.workDate)}
                      className="space-y-3 rounded-xl border border-border bg-surface p-4"
                    >
                      <h2 className="font-semibold">
                        {wibWorkDate(row.workDate)}
                      </h2>
                      <StatusBadge status={row.status} />
                      <dl className="grid grid-cols-3 gap-4 text-sm">
                        {[
                          ['Masuk', time(row.checkInAt)],
                          ['Pulang', time(row.checkOutAt)],
                          ['Durasi', attendanceDuration(row.durationSeconds)],
                        ].map(([label, text]) => (
                          <div key={label}>
                            <dt>{label}</dt>
                            <dd>{text}</dd>
                          </div>
                        ))}
                      </dl>
                      {photo(row)}
                    </article>
                  ))}
                </div>
              </>
            )}
            <nav
              aria-label="Halaman riwayat"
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
                Halaman {page} dari {Math.max(1, history.data.meta.totalPages)}
              </p>
              <Button
                variant="secondary"
                disabled={page >= history.data.meta.totalPages}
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
          attendanceId={selected.row.attendanceId}
          type={selected.type}
          title={selected.type === 'CHECK_IN' ? 'Foto masuk' : 'Foto pulang'}
          caption={`${selected.type === 'CHECK_IN' ? 'Masuk' : 'Pulang'} ${time(selected.type === 'CHECK_IN' ? selected.row.checkInAt : selected.row.checkOutAt)} · ${wibWorkDate(selected.row.workDate)}`}
          onClose={() => setSelected(undefined)}
        />
      )}
    </>
  );
}
