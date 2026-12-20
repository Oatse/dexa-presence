import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import type {
  AttendanceRecord,
  AttendanceRecordsResponse,
  Department,
  MonitoringSummary,
  MonitoringTodayResponse,
  MonitoringTodayRow,
} from '@dexa/contracts';
import { Users } from 'lucide-react';
import { api } from '../../lib/api';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Avatar } from '../../components/ui/avatar';
import { Card } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { PageHeader } from '../../components/shared/PageHeader';
import { DataTable } from '../../components/shared/DataTable';
import { useTableSort } from '../../components/shared/useTableSort';
import { EmptyState } from '../../components/shared/EmptyState';
import { Pagination } from '../../components/shared/Pagination';
import { ErrorState } from '../../components/shared/ErrorState';
import { FormError } from '../../components/shared/FormError';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { EvidenceButtons } from '../../components/shared/EvidenceButtons';
import { EvidenceViewer } from '../../components/shared/EvidenceViewer';
import {
  attendanceDuration,
  wibDate,
  wibTimeLabel,
  wibWorkDate,
} from '../attendance/wib';
import { selectClass } from '../employees/EmployeeDialog';
import { AttendanceDetail } from './AttendanceDetail';

const filterNames = [
  'q',
  'departemen',
  'status',
  'halaman',
  'dari',
  'sampai',
  'urut',
  'arah',
];
const statusLabels = {
  BELUM_ABSEN: 'Belum Absen',
  SEDANG_BEKERJA: 'Sedang Bekerja',
  SELESAI: 'Selesai',
  BELUM_LENGKAP: 'Belum Lengkap',
};

export function employeeIdentity(row: MonitoringTodayRow | AttendanceRecord) {
  return 'employee' in row ? row.employee : row;
}

export function MonitoringPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'riwayat' ? 'riwayat' : 'today';
  const isHistory = tab === 'riwayat';
  const { sort, onSort } = useTableSort(
    isHistory
      ? ['workDate', 'checkIn', 'checkOut']
      : [
          'name',
          'nik',
          'department',
          'status',
          'checkIn',
          'checkOut',
          'duration',
        ],
  );
  const value = Number(params.get('halaman') ?? 1);
  const page = Number.isSafeInteger(value) && value > 0 ? value : 1;
  const q = params.get('q') ?? '';
  const departmentId = params.get('departemen') ?? '';
  const statuses = isHistory
    ? (['SEDANG_BEKERJA', 'SELESAI', 'BELUM_LENGKAP'] as const)
    : (['BELUM_ABSEN', 'SEDANG_BEKERJA', 'SELESAI'] as const);
  const status = statuses.find((item) => item === params.get('status')) ?? '';
  const from = params.get('dari') ?? '';
  const to = params.get('sampai') ?? '';
  const [rangeError, setRangeError] = useState<string>();
  const [detail, setDetail] = useState<string>();
  const [selected, setSelected] = useState<{
    row: MonitoringTodayRow;
    type: 'CHECK_IN' | 'CHECK_OUT';
  }>();
  const filters = new URLSearchParams();
  if (q) filters.set('q', q);
  if (departmentId) filters.set('departmentId', departmentId);
  const summary = useQuery({
    queryKey: ['monitoring', 'summary', q, departmentId],
    queryFn: ({ signal }) =>
      api<MonitoringSummary>(
        `/monitoring/summary${filters.size ? `?${filters}` : ''}`,
        { signal },
      ),
    enabled: !isHistory,
    refetchOnWindowFocus: 'always',
  });
  const query = new URLSearchParams({ page: String(page), limit: '10' });
  filters.forEach((v, k) => query.set(k, v));
  if (status) query.set('status', status);
  if (isHistory && from) query.set('from', from);
  if (isHistory && to) query.set('to', to);
  if (sort) {
    query.set('sort', sort.key);
    query.set('order', sort.order);
  }
  const today = useQuery({
    queryKey: ['monitoring', 'today', query.toString()],
    queryFn: ({ signal }) =>
      api<MonitoringTodayResponse>(`/monitoring/today?${query}`, { signal }),
    enabled: !isHistory,
    refetchOnWindowFocus: 'always',
  });
  const history = useQuery({
    queryKey: ['monitoring', 'history', query.toString()],
    queryFn: ({ signal }) =>
      api<AttendanceRecordsResponse>(`/attendances?${query}`, { signal }),
    enabled: isHistory,
    refetchOnWindowFocus: 'always',
  });
  const departments = useQuery({
    queryKey: ['departments'],
    queryFn: ({ signal }) => api<Department[]>('/departments', { signal }),
  });
  const active = isHistory ? history : today;
  function update(values: Record<string, string>) {
    setParams((previous) => {
      const updated = new URLSearchParams(previous);
      updated.delete('halaman');
      for (const [key, text] of Object.entries(values)) {
        if (text) updated.set(key, text);
        else updated.delete(key);
      }
      return updated;
    });
  }
  function tabUrl(next: string) {
    const updated = new URLSearchParams(params);
    if (next !== tab) {
      for (const name of filterNames) {
        const current = updated.get(name);
        if (current) updated.set(`${tab}.${name}`, current);
        else updated.delete(`${tab}.${name}`);
        updated.delete(name);
        const saved = updated.get(`${next}.${name}`);
        if (saved) updated.set(name, saved);
        updated.delete(`${next}.${name}`);
      }
    }
    if (next === 'riwayat') updated.set('tab', next);
    else updated.delete('tab');
    return `?${updated}`;
  }
  const identity = (
    employee: MonitoringTodayRow | AttendanceRecord['employee'],
  ) => (
    <div className="flex items-center gap-3">
      <Avatar name={employee.fullName} />
      <div className="min-w-0 leading-tight">
        <p className="truncate font-semibold">{employee.fullName}</p>
        <p className="mt-1 text-xs font-normal text-muted tabular-nums">
          {employee.nik}
        </p>
        {'status' in employee && employee.status === 'INACTIVE' && (
          <p className="mt-1 text-xs font-normal text-muted">Nonaktif</p>
        )}
      </div>
    </div>
  );
  const action = (
    row: MonitoringTodayRow | AttendanceRecord,
    size: 'sm' | 'md',
  ) =>
    'employee' in row ? (
      <Button
        variant="secondary"
        size={size}
        onClick={() => setDetail(row.attendanceId)}
      >
        Detail
      </Button>
    ) : row.attendanceId ? (
      <EvidenceButtons
        evidence={row.evidence}
        expired={row.expiredEvidence}
        size={size}
        onSelect={(type) => setSelected({ row, type })}
      />
    ) : size === 'sm' ? (
      // No attendance yet, so "no photo" would only repeat the status; mobile cards show nothing.
      <span aria-hidden="true">—</span>
    ) : null;
  const rows = isHistory ? history.data?.data : today.data?.data;
  return (
    <>
      <PageHeader
        title="Monitoring"
        subtitle={
          today.data ? wibWorkDate(today.data.workDate) : wibDate(new Date())
        }
      />
      <nav
        aria-label="Tampilan monitoring"
        className="mb-5 flex gap-2 border-b border-divider"
      >
        {(
          [
            ['today', 'Hari ini'],
            ['riwayat', 'Riwayat'],
          ] as const
        ).map(([key, label]) => (
          <Link
            key={key}
            to={tabUrl(key)}
            aria-current={tab === key ? 'page' : undefined}
            className={`inline-flex min-h-11 items-center border-b-2 px-4 text-sm font-semibold ${tab === key ? 'border-primary text-primary' : 'border-transparent text-secondary'}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      {!isHistory && (
        <section aria-label="Ringkasan absensi" className="mb-5">
          <div className="grid grid-cols-2 divide-x divide-divider border-y border-divider py-2 lg:grid-cols-4">
            {(
              [
                ['Total karyawan', 'total', ''],
                ['Belum Absen', 'belumAbsen', 'BELUM_ABSEN'],
                ['Sedang Bekerja', 'sedangBekerja', 'SEDANG_BEKERJA'],
                ['Selesai', 'selesai', 'SELESAI'],
              ] as const
            ).map(([label, key, filter]) => (
              <div key={key}>
                <button
                  type="button"
                  aria-label={`${label} ${summary.isError || !summary.data ? '—' : summary.data[key]}`}
                  aria-pressed={status === filter}
                  aria-describedby={
                    summary.isError ? 'summary-error' : undefined
                  }
                  onClick={() =>
                    update({ status: status === filter ? '' : filter })
                  }
                  className={`min-h-16 w-full rounded-lg px-4 py-2 text-left hover:bg-subtle ${status === filter ? 'ring-1 ring-border-strong' : ''}`}
                >
                  <span className="block text-xs text-secondary">{label}</span>
                  <span className="mt-1 block text-xl font-semibold tabular-nums">
                    {summary.isError || !summary.data ? '—' : summary.data[key]}
                  </span>
                </button>
              </div>
            ))}
          </div>
          {summary.isError && (
            <div
              id="summary-error"
              role="status"
              className="mt-3 flex flex-wrap items-center gap-3 text-sm text-secondary"
            >
              <p>Ringkasan absensi sedang tidak tersedia.</p>
              <Button
                variant="secondary"
                onClick={() => void summary.refetch()}
              >
                Muat ulang ringkasan
              </Button>
            </div>
          )}
        </section>
      )}
      <div className="filter-toolbar">
        <form
          key={`${tab}-${q}-${departmentId}-${status}-${from}-${to}`}
          className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const values = Object.fromEntries(
              [
                'q',
                'departemen',
                'status',
                ...(isHistory ? ['dari', 'sampai'] : []),
              ].map((key) => {
                const value = form.get(key);
                return [key, typeof value === 'string' ? value.trim() : ''];
              }),
            );
            const days =
              (Date.parse(values.sampai ?? '') -
                Date.parse(values.dari ?? '')) /
                86_400_000 +
              1;
            if (
              isHistory &&
              values.dari &&
              values.sampai &&
              !(days >= 1 && days <= 366)
            ) {
              setRangeError(
                'Tanggal Sampai harus setelah Dari, paling lama 366 hari.',
              );
              return;
            }
            setRangeError(undefined);
            update(values);
          }}
        >
          <div className="col-span-2 sm:min-w-48 sm:flex-1">
            <Label htmlFor="monitoring-search">Cari</Label>
            <Input
              id="monitoring-search"
              name="q"
              placeholder="Nama atau NIK"
              defaultValue={q}
            />
          </div>
          <div className="sm:w-44">
            <Label htmlFor="monitoring-department">Departemen</Label>
            <select
              id="monitoring-department"
              name="departemen"
              className={selectClass}
              defaultValue={departmentId}
            >
              <option value="">Semua departemen</option>
              {departments.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:w-44">
            <Label htmlFor="monitoring-status">Status</Label>
            <select
              id="monitoring-status"
              name="status"
              className={selectClass}
              defaultValue={status}
            >
              <option value="">Semua status</option>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {statusLabels[s]}
                </option>
              ))}
            </select>
          </div>
          {isHistory && (
            <>
              {[
                ['dari', 'Dari', from || history.data?.range.from],
                ['sampai', 'Sampai', to || history.data?.range.to],
              ].map(([key, label, date]) => (
                <div key={key} className="sm:w-40">
                  <Label htmlFor={`monitoring-${key}`}>{label}</Label>
                  <Input
                    id={`monitoring-${key}`}
                    name={key}
                    type="date"
                    defaultValue={date ?? ''}
                  />
                </div>
              ))}
            </>
          )}
          <Button type="submit" className="col-span-2">
            Terapkan
          </Button>
        </form>
        {isHistory && (
          <div className="[&:has(p)]:mt-3">
            <FormError message={rangeError} />
          </div>
        )}
        {departments.isError && (
          <p role="status" className="mt-3 text-sm text-secondary">
            Departemen gagal dimuat.{' '}
            <Button variant="ghost" onClick={() => void departments.refetch()}>
              Muat ulang departemen
            </Button>
          </p>
        )}
      </div>
      {active.isPending ? (
        <Card>
          <Skeleton />
        </Card>
      ) : active.isError ? (
        <ErrorState
          attendance
          error={active.error}
          retry={() => void active.refetch()}
        />
      ) : (
        <>
          {!rows?.length ? (
            <EmptyState
              icon={Users}
              message={
                isHistory
                  ? 'Tidak ada absensi pada rentang ini.'
                  : 'Tidak ada karyawan sesuai filter.'
              }
            />
          ) : (
            <>
              <DataTable
                sort={sort}
                onSort={onSort}
                caption={
                  isHistory
                    ? 'Riwayat absensi karyawan'
                    : 'Absensi karyawan hari ini'
                }
                columns={[
                  ...(isHistory
                    ? [{ label: 'Tanggal', sort: 'workDate' }]
                    : []),
                  isHistory ? 'Karyawan' : { label: 'Karyawan', sort: 'name' },
                  isHistory
                    ? 'Departemen'
                    : { label: 'Departemen', sort: 'department' },
                  isHistory ? 'Status' : { label: 'Status', sort: 'status' },
                  { label: 'Masuk', sort: 'checkIn' },
                  { label: 'Pulang', sort: 'checkOut' },
                  isHistory ? 'Durasi' : { label: 'Durasi', sort: 'duration' },
                  isHistory ? 'Aksi' : 'Foto',
                ]}
              >
                {rows.map((row) => (
                  <tr
                    key={'employee' in row ? row.attendanceId : row.employeeId}
                  >
                    {'employee' in row && (
                      <td className="whitespace-nowrap">
                        {wibWorkDate(row.workDate)}
                      </td>
                    )}
                    <th scope="row">{identity(employeeIdentity(row))}</th>
                    <td className="text-secondary">
                      {employeeIdentity(row).department}
                    </td>
                    <td>
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="whitespace-nowrap tabular-nums">
                      {wibTimeLabel(row.checkInAt)}
                    </td>
                    <td className="whitespace-nowrap tabular-nums">
                      {wibTimeLabel(row.checkOutAt)}
                    </td>
                    <td className="whitespace-nowrap tabular-nums">
                      {attendanceDuration(row.durationSeconds)}
                    </td>
                    <td>{action(row, 'sm')}</td>
                  </tr>
                ))}
              </DataTable>
              <div className="space-y-3 md:hidden">
                {rows.map((row) => (
                  <Card
                    as="article"
                    key={'employee' in row ? row.attendanceId : row.employeeId}
                    aria-label={employeeIdentity(row).fullName}
                    className="space-y-4 p-4"
                  >
                    {'employee' in row && (
                      <p className="text-sm">{wibWorkDate(row.workDate)}</p>
                    )}
                    <div className="flex items-start justify-between gap-3">
                      {identity(employeeIdentity(row))}
                      <StatusBadge status={row.status} />
                    </div>
                    <p className="text-sm text-secondary">
                      {employeeIdentity(row).department}
                    </p>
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
                    {action(row, 'md')}
                  </Card>
                ))}
              </div>
            </>
          )}
          <Pagination
            label={
              isHistory ? 'Halaman riwayat monitoring' : 'Halaman monitoring'
            }
            page={page}
            totalPages={active.data?.meta.totalPages ?? 0}
            total={active.data?.meta.total ?? 0}
            limit={active.data?.meta.limit ?? 10}
            onPage={(next) => update({ halaman: String(next) })}
          />
        </>
      )}
      {detail && (
        <AttendanceDetail
          key={detail}
          attendanceId={detail}
          onClose={() => setDetail(undefined)}
        />
      )}
      {selected && (
        <EvidenceViewer
          key={`${selected.row.attendanceId}-${selected.type}`}
          attendanceId={selected.row.attendanceId!}
          type={selected.type}
          title="Foto absensi"
          onClose={() => setSelected(undefined)}
        />
      )}
    </>
  );
}
