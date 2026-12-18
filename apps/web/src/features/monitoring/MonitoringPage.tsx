import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import type {
  MonitoringTodayResponse,
  MonitoringTodayRow,
} from '@dexa/contracts';
import { Image as ImageIcon, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { Button } from '../../components/ui/button';
import { Avatar } from '../../components/ui/avatar';
import { Card } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { PageHeader } from '../../components/shared/PageHeader';
import { DataTable } from '../../components/shared/DataTable';
import { EmptyState } from '../../components/shared/EmptyState';
import { Pagination } from '../../components/shared/Pagination';
import { ErrorState } from '../../components/shared/ErrorState';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { wibDate, wibTimeLabel } from '../attendance/wib';
import { EvidenceViewer } from '../../components/shared/EvidenceViewer';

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
  const photo = (row: MonitoringTodayRow, size: 'sm' | 'md') =>
    row.evidence.length ? (
      <div className="flex flex-wrap gap-2">
        {row.evidence.map((type) => (
          <Button
            key={type}
            variant="secondary"
            size={size}
            onClick={() => setSelected({ row, type })}
          >
            <ImageIcon size={15} aria-hidden="true" />
            {type === 'CHECK_IN' ? 'Foto masuk' : 'Foto pulang'}
          </Button>
        ))}
      </div>
    ) : (
      <span className="text-muted">—</span>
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
      <PageHeader
        title="Monitoring"
        subtitle={wibDate(
          today.data
            ? new Date(`${today.data.workDate}T00:00:00+07:00`)
            : new Date(),
        )}
        actions={
          today.data && (
            <p className="inline-flex items-center gap-2 self-start rounded-full border border-border bg-surface px-3 py-1.5 text-sm text-secondary shadow-xs sm:self-auto">
              <Users size={16} aria-hidden="true" />
              <span className="tabular-nums">
                {today.data.meta.total} karyawan aktif
              </span>
            </p>
          )
        }
      />
      {today.isPending ? (
        <Card>
          <Skeleton />
        </Card>
      ) : today.isError ? (
        <ErrorState error={today.error} retry={() => void today.refetch()} />
      ) : (
        <>
          {today.data.data.length === 0 ? (
            <EmptyState
              icon={Users}
              message="Belum ada karyawan pada halaman ini."
            />
          ) : (
            <>
              <DataTable
                caption="Absensi karyawan hari ini"
                columns={[
                  'Karyawan',
                  'Departemen',
                  'Status',
                  'Masuk',
                  'Pulang',
                  'Foto',
                ]}
              >
                {today.data.data.map((row) => (
                  <tr key={row.employeeId}>
                    <th scope="row">
                      <div className="flex items-center gap-3">
                        <Avatar name={row.fullName} />
                        <div className="min-w-0 leading-tight">
                          <p className="truncate">{row.fullName}</p>
                          <p className="mt-0.5 text-xs font-normal text-muted tabular-nums">
                            {row.nik}
                          </p>
                        </div>
                      </div>
                    </th>
                    <td className="text-secondary">{row.department}</td>
                    <td>
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="whitespace-nowrap tabular-nums">
                      {wibTimeLabel(row.checkInAt)}
                    </td>
                    <td className="whitespace-nowrap tabular-nums">
                      {wibTimeLabel(row.checkOutAt)}
                    </td>
                    <td>{photo(row, 'sm')}</td>
                  </tr>
                ))}
              </DataTable>
              <div className="space-y-3 md:hidden">
                {today.data.data.map((row) => (
                  <Card
                    as="article"
                    key={row.employeeId}
                    aria-label={row.fullName}
                    className="space-y-4 p-4"
                  >
                    <div className="flex items-start gap-3">
                      <Avatar name={row.fullName} />
                      <div className="min-w-0 flex-1 leading-tight">
                        <h2 className="truncate text-sm font-semibold">
                          {row.fullName}
                        </h2>
                        <p className="mt-1 truncate text-xs text-muted">
                          {row.nik} · {row.department}
                        </p>
                      </div>
                      <StatusBadge status={row.status} />
                    </div>
                    <dl className="grid grid-cols-2 gap-3 rounded-xl bg-subtle p-3 text-sm">
                      {[
                        ['Masuk', wibTimeLabel(row.checkInAt)],
                        ['Pulang', wibTimeLabel(row.checkOutAt)],
                      ].map(([label, text]) => (
                        <div key={label}>
                          <dt className="text-xs text-secondary">{label}</dt>
                          <dd className="mt-1 font-medium tabular-nums">
                            {text}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {row.evidence.length > 0 && photo(row, 'md')}
                  </Card>
                ))}
              </div>
            </>
          )}
          <Pagination
            label="Halaman monitoring"
            page={page}
            totalPages={today.data.meta.totalPages}
            onPage={navigate}
          />
        </>
      )}
      {selected && (
        <EvidenceViewer
          key={`${selected.row.attendanceId}-${selected.type}`}
          attendanceId={selected.row.attendanceId!}
          type={selected.type}
          title="Foto absensi"
          caption={`${selected.row.fullName} · ${selected.type === 'CHECK_IN' ? 'Masuk' : 'Pulang'} ${wibTimeLabel(selected.type === 'CHECK_IN' ? selected.row.checkInAt : selected.row.checkOutAt)} · ${wibDate(new Date(selected.row.checkInAt!))}`}
          onClose={() => setSelected(undefined)}
        />
      )}
    </>
  );
}
