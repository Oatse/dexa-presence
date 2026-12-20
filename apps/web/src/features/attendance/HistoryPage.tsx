import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import type {
  AttendanceHistoryItem,
  AttendanceHistoryResponse,
} from '@dexa/contracts';
import { CalendarSearch } from 'lucide-react';
import { api } from '../../lib/api';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Card } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { PageHeader } from '../../components/shared/PageHeader';
import { DataTable } from '../../components/shared/DataTable';
import { useTableSort } from '../../components/shared/useTableSort';
import { EmptyState } from '../../components/shared/EmptyState';
import { Pagination } from '../../components/shared/Pagination';
import { FormError } from '../../components/shared/FormError';
import { ErrorState } from '../../components/shared/ErrorState';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { EvidenceButtons } from '../../components/shared/EvidenceButtons';
import { EvidenceViewer } from '../../components/shared/EvidenceViewer';
import { attendanceDuration, wibTimeLabel, wibWorkDate } from './wib';

export function HistoryPage() {
  const [params, setParams] = useSearchParams();
  const { sort, onSort } = useTableSort(['workDate', 'checkIn', 'checkOut']);
  const value = Number(params.get('halaman') ?? 1);
  const page = Number.isSafeInteger(value) && value > 0 ? value : 1;
  const from = params.get('dari');
  const to = params.get('sampai');
  const [selected, setSelected] = useState<{
    row: AttendanceHistoryItem;
    type: 'CHECK_IN' | 'CHECK_OUT';
  }>();
  const [rangeError, setRangeError] = useState<string>();
  const history = useQuery({
    queryKey: ['attendance', 'history', page, from, to, sort],
    queryFn: ({ signal }) => {
      const query = new URLSearchParams({ page: String(page), limit: '10' });
      if (from !== null) query.set('from', from);
      if (to !== null) query.set('to', to);
      if (sort) {
        query.set('sort', sort.key);
        query.set('order', sort.order);
      }
      return api<AttendanceHistoryResponse>(`/attendances/me?${query}`, {
        signal,
      });
    },
    refetchOnWindowFocus: 'always',
  });
  function navigate(next: number) {
    setParams((previous) => {
      const updated = new URLSearchParams(previous);
      updated.set('halaman', String(next));
      return updated;
    });
  }
  return (
    <>
      <PageHeader title="Riwayat Absensi" />
      <div className="filter-toolbar">
        <form
          key={`${from}-${to}`}
          className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const [start, end] = [form.get('dari'), form.get('sampai')].map(
              (date) => (typeof date === 'string' ? date : ''),
            ) as [string, string];
            const days = (Date.parse(end) - Date.parse(start)) / 86_400_000 + 1;
            // Same bounds the server enforces; a retry could never fix them.
            if (start && end && !(days >= 1 && days <= 366)) {
              setRangeError(
                'Tanggal Sampai harus setelah Dari, paling lama 366 hari.',
              );
              return;
            }
            setRangeError(undefined);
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
          <div className="sm:w-44">
            <Label htmlFor="history-from">Dari</Label>
            <Input
              id="history-from"
              name="dari"
              type="date"
              defaultValue={from ?? history.data?.range.from ?? ''}
            />
          </div>
          <div className="sm:w-44">
            <Label htmlFor="history-to">Sampai</Label>
            <Input
              id="history-to"
              name="sampai"
              type="date"
              defaultValue={to ?? history.data?.range.to ?? ''}
            />
          </div>
          <Button type="submit" className="col-span-2 sm:col-span-1">
            Terapkan
          </Button>
        </form>
        <div className="[&:has(p)]:mt-3">
          <FormError message={rangeError} />
        </div>
      </div>
      {history.isPending ? (
        <Card>
          <Skeleton />
        </Card>
      ) : history.isError ? (
        <ErrorState
          error={history.error}
          retry={() => void history.refetch()}
        />
      ) : (
        <>
          {history.data.data.length === 0 ? (
            <EmptyState
              icon={CalendarSearch}
              message="Belum ada absensi pada rentang ini."
            />
          ) : (
            <>
              <DataTable
                caption="Riwayat absensi pribadi"
                sort={sort}
                onSort={onSort}
                columns={[
                  { label: 'Tanggal', sort: 'workDate' },
                  'Status',
                  { label: 'Masuk', sort: 'checkIn' },
                  { label: 'Pulang', sort: 'checkOut' },
                  'Durasi',
                  'Foto',
                ]}
              >
                {history.data.data.map((row) => (
                  <tr key={row.attendanceId}>
                    <th scope="row" className="whitespace-nowrap">
                      {wibWorkDate(row.workDate)}
                    </th>
                    <td>
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="whitespace-nowrap tabular-nums">
                      {wibTimeLabel(row.checkInAt)}
                    </td>
                    <td className="whitespace-nowrap tabular-nums">
                      {wibTimeLabel(row.checkOutAt)}
                    </td>
                    <td className="whitespace-nowrap tabular-nums text-secondary">
                      {attendanceDuration(row.durationSeconds)}
                    </td>
                    <td>
                      <EvidenceButtons
                        evidence={row.evidence}
                        expired={row.expiredEvidence}
                        size="sm"
                        onSelect={(type) => setSelected({ row, type })}
                      />
                    </td>
                  </tr>
                ))}
              </DataTable>
              <div className="space-y-3 md:hidden">
                {history.data.data.map((row) => (
                  <Card
                    as="article"
                    key={row.attendanceId}
                    aria-label={wibWorkDate(row.workDate)}
                    className="space-y-4 p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="text-sm font-semibold">
                        {wibWorkDate(row.workDate)}
                      </h2>
                      <StatusBadge status={row.status} />
                    </div>
                    <dl className="grid grid-cols-3 gap-3 rounded-xl bg-subtle p-3 text-sm">
                      {[
                        ['Masuk', wibTimeLabel(row.checkInAt)],
                        ['Pulang', wibTimeLabel(row.checkOutAt)],
                        ['Durasi', attendanceDuration(row.durationSeconds)],
                      ].map(([label, text]) => (
                        <div key={label}>
                          <dt className="text-xs text-secondary">{label}</dt>
                          <dd className="mt-1 font-medium tabular-nums">
                            {text}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <EvidenceButtons
                      evidence={row.evidence}
                      expired={row.expiredEvidence}
                      onSelect={(type) => setSelected({ row, type })}
                    />
                  </Card>
                ))}
              </div>
            </>
          )}
          <Pagination
            label="Halaman riwayat"
            page={page}
            totalPages={history.data.meta.totalPages}
            total={history.data.meta.total}
            limit={history.data.meta.limit}
            onPage={navigate}
          />
        </>
      )}
      {selected && (
        <EvidenceViewer
          key={`${selected.row.attendanceId}-${selected.type}`}
          attendanceId={selected.row.attendanceId}
          type={selected.type}
          title={selected.type === 'CHECK_IN' ? 'Foto masuk' : 'Foto pulang'}
          onClose={() => setSelected(undefined)}
        />
      )}
    </>
  );
}
