import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import type {
  Department,
  Employee,
  EmployeeCreated,
  Paginated,
} from '@dexa/contracts';
import { Pencil, Users, UserMinus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Card } from '../../components/ui/card';
import { Avatar } from '../../components/ui/avatar';
import { Skeleton } from '../../components/ui/skeleton';
import { PageHeader } from '../../components/shared/PageHeader';
import { DataTable } from '../../components/shared/DataTable';
import { useTableSort } from '../../components/shared/useTableSort';
import { Pagination } from '../../components/shared/Pagination';
import { EmptyState } from '../../components/shared/EmptyState';
import { ErrorState } from '../../components/shared/ErrorState';
import { FormError } from '../../components/shared/FormError';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { EmployeeForm } from './EmployeeForm';
import { CredentialsDialog } from './CredentialsDialog';
import { EmployeeDialog, selectClass } from './EmployeeDialog';

const date = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const joinDate = (employee: Employee) =>
  date.format(new Date(employee.joinDate));

function positionMenu(details: HTMLDetailsElement) {
  const rect = details.getBoundingClientRect();
  const menu = details.querySelector('div')!;
  menu.style.top = `${Math.min(rect.bottom + 4, window.innerHeight - 128)}px`;
  menu.style.left = `${Math.max(8, Math.min(rect.right - 192, window.innerWidth - 200))}px`;
}

const checkClass = 'size-4 cursor-pointer accent-primary align-middle';
const barButton =
  'inline-flex min-h-9 items-center gap-2 rounded-lg px-3 font-medium hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent';

export function EmployeesPage() {
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const { sort, onSort } = useTableSort([
    'name',
    'nik',
    'email',
    'department',
    'joinDate',
    'status',
  ]);
  const value = Number(params.get('halaman') ?? 1);
  const page = Number.isSafeInteger(value) && value > 0 ? value : 1;
  const q = params.get('q') ?? '';
  const departmentId = params.get('departemen') ?? '';
  const rawStatus = params.get('status');
  const status =
    rawStatus === 'INACTIVE' || rawStatus === 'ALL' ? rawStatus : 'ACTIVE';
  const [form, setForm] = useState<Employee | 'create'>();
  const [created, setCreated] = useState<EmployeeCreated>();
  const [resetting, setResetting] = useState<Employee>();
  const [deactivating, setDeactivating] = useState<Employee[]>();
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const departments = useQuery({
    queryKey: ['departments'],
    queryFn: ({ signal }) => api<Department[]>('/departments', { signal }),
  });
  const employees = useQuery({
    queryKey: ['employees', q, departmentId, status, page, sort],
    queryFn: ({ signal }) => {
      const query = new URLSearchParams({
        status,
        page: String(page),
        limit: '10',
      });
      // The server rejects empty filters, so only send the ones in use.
      if (q) query.set('q', q);
      if (departmentId) query.set('departmentId', departmentId);
      if (sort) {
        query.set('sort', sort.key);
        query.set('order', sort.order);
      }
      return api<Paginated<Employee>>(`/employees?${query}`, { signal });
    },
    refetchOnWindowFocus: 'always',
  });
  // Selection belongs to one page, filter and sort; changing them starts empty.
  const scope = `${q}|${departmentId}|${status}|${page}|${sort?.key ?? ''}|${sort?.order ?? ''}`;
  const [selection, setSelection] = useState({ scope, ids: [] as string[] });
  if (selection.scope !== scope) setSelection({ scope, ids: [] });
  const selectable = (employees.data?.data ?? []).filter(
    (employee) => employee.role !== 'HR_ADMIN',
  );
  const selected =
    selection.scope === scope
      ? selectable.filter((employee) => selection.ids.includes(employee.id))
      : [];
  const select = (ids: string[]) => setSelection({ scope, ids });
  const isSelected = (employee: Employee) => selected.includes(employee);
  function toggle(employee: Employee) {
    select(
      isSelected(employee)
        ? selected.filter((item) => item !== employee).map((item) => item.id)
        : [...selected.map((item) => item.id), employee.id],
    );
  }
  useEffect(() => {
    // Native focus can scroll the table while opening a fixed menu.
    function closeMenus(event: Event) {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
      document
        .querySelectorAll<HTMLDetailsElement>(
          'details[data-employee-actions][open]',
        )
        .forEach((menu) => {
          if (
            !(event instanceof PointerEvent) ||
            !menu.contains(event.target as Node)
          ) {
            menu.open = false;
            if (event instanceof KeyboardEvent)
              menu.querySelector('summary')?.focus();
          }
        });
    }
    document.addEventListener('pointerdown', closeMenus);
    document.addEventListener('keydown', closeMenus);
    function moveMenus() {
      document
        .querySelectorAll<HTMLDetailsElement>(
          'details[data-employee-actions][open]',
        )
        .forEach((details) => {
          const rect = details.getBoundingClientRect();
          if (rect.bottom < 0 || rect.top > window.innerHeight)
            details.open = false;
          else positionMenu(details);
        });
    }
    window.addEventListener('scroll', moveMenus, true);
    return () => {
      window.removeEventListener('scroll', moveMenus, true);
      document.removeEventListener('pointerdown', closeMenus);
      document.removeEventListener('keydown', closeMenus);
    };
  }, []);
  function closeReset() {
    setResetting(undefined);
    setActionError(undefined);
  }
  async function resetPassword(employee: Employee) {
    setPending(true);
    setActionError(undefined);
    try {
      const credentials = await api<EmployeeCreated>(
        `/employees/${employee.id}/reset-password`,
        { method: 'POST' },
      );
      setResetting(undefined);
      setCreated(credentials);
      toast.success('Kata sandi berhasil direset.');
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }
  function filter(name: string, value: string) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set(name, value);
      else next.delete(name);
      next.delete('halaman');
      return next;
    });
  }
  function saved(credentials?: EmployeeCreated) {
    setForm(undefined);
    setCreated(credentials);
    void client.invalidateQueries({ queryKey: ['employees'] });
  }
  async function activate(employee: Employee) {
    setPending(true);
    setActionError(undefined);
    try {
      await api(`/employees/${employee.id}/activate`, { method: 'POST' });
      void client.invalidateQueries({ queryKey: ['employees'] });
      void client.invalidateQueries({ queryKey: ['monitoring'] });
      toast.success('Karyawan berhasil diaktifkan.');
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }
  async function deactivate(list: Employee[]) {
    setPending(true);
    setActionError(undefined);
    // DELETE is idempotent, so a partial failure can simply be confirmed again.
    const results = await Promise.allSettled(
      list.map((employee) =>
        api(`/employees/${employee.id}`, { method: 'DELETE' }),
      ),
    );
    setPending(false);
    void client.invalidateQueries({ queryKey: ['employees'] });
    void client.invalidateQueries({ queryKey: ['monitoring'] });
    const failed = results.filter((result) => result.status === 'rejected');
    if (failed.length > 0) {
      const reason = errorMessage(failed[0]!.reason);
      setActionError(
        list.length === 1
          ? reason
          : `${failed.length} dari ${list.length} karyawan gagal dinonaktifkan. ${reason}`,
      );
      return;
    }
    setDeactivating(undefined);
    select([]);
    toast.success(
      list.length === 1
        ? 'Karyawan berhasil dinonaktifkan.'
        : `${list.length} karyawan berhasil dinonaktifkan.`,
    );
  }
  function actions(employee: Employee, size: 'sm' | 'md') {
    return employee.role === 'HR_ADMIN' ? (
      <span className="text-xs text-secondary">Admin</span>
    ) : (
      <div className="flex gap-2 whitespace-nowrap">
        <Button
          variant="secondary"
          size={size}
          disabled={pending || !departments.data}
          onClick={() => setForm(employee)}
        >
          Ubah
        </Button>
        <details
          data-employee-actions
          className="relative"
          onToggle={(event) => {
            if (event.currentTarget.open) positionMenu(event.currentTarget);
          }}
          onClick={(event) => {
            if (!(event.target as HTMLElement).closest('button')) return;
            event.currentTarget.open = false;
            // The dialog that opens next returns focus here, not to a hidden menu item.
            event.currentTarget.querySelector('summary')?.focus();
          }}
          onBlur={(event) => {
            // A menu left by Tab would cover the next row's controls.
            if (!event.currentTarget.contains(event.relatedTarget))
              event.currentTarget.open = false;
          }}
        >
          <summary
            className={`flex ${size === 'md' ? 'min-h-11' : 'min-h-10'} cursor-pointer items-center rounded-lg border border-border px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2`}
          >
            Lainnya
          </summary>
          <div className="fixed z-10 flex w-48 flex-col gap-1 rounded-lg border border-border bg-surface p-2 shadow-sm">
            {employee.status === 'ACTIVE' && (
              <Button
                variant="secondary"
                size={size}
                disabled={pending}
                onClick={() => {
                  setActionError(undefined);
                  setResetting(employee);
                }}
              >
                Reset kata sandi
              </Button>
            )}
            <Button
              variant="secondary"
              size={size}
              disabled={pending}
              onClick={() => {
                setActionError(undefined);
                if (employee.status === 'ACTIVE') setDeactivating([employee]);
                else void activate(employee);
              }}
            >
              {employee.status === 'ACTIVE' ? 'Nonaktifkan' : 'Aktifkan'}
            </Button>
          </div>
        </details>
      </div>
    );
  }
  const identity = (employee: Employee) => (
    <div className="flex items-center gap-3">
      <Avatar name={employee.fullName} />
      <div>
        <span className="font-medium">{employee.fullName}</span>
        <p className="mt-0.5 text-xs text-muted">{employee.nik}</p>
      </div>
    </div>
  );
  return (
    <>
      <PageHeader
        title="Data Karyawan"
        actions={
          <Button
            disabled={!departments.data || pending}
            onClick={() => setForm('create')}
          >
            Tambah karyawan
          </Button>
        }
      />
      <div className="filter-toolbar">
        <div className="grid items-end gap-3 sm:grid-cols-[2fr_1fr_1fr_auto]">
          <form
            id="employee-search-form"
            key={q}
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const value = new FormData(event.currentTarget).get('q');
              filter('q', typeof value === 'string' ? value.trim() : '');
            }}
          >
            <div className="min-w-0 flex-1">
              <Label htmlFor="employee-search">Cari</Label>
              <Input
                id="employee-search"
                name="q"
                defaultValue={q}
                placeholder="Nama, email, atau NIK"
                type="search"
                maxLength={100}
              />
            </div>
          </form>
          <div>
            <Label htmlFor="department-filter">Departemen</Label>
            <select
              id="department-filter"
              className={selectClass}
              value={departmentId}
              onChange={(event) => filter('departemen', event.target.value)}
              disabled={!departments.data}
            >
              <option value="">Semua</option>
              {departments.data?.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="status-filter">Status</Label>
            <select
              id="status-filter"
              className={selectClass}
              value={status}
              onChange={(event) => filter('status', event.target.value)}
            >
              <option value="ACTIVE">Aktif</option>
              <option value="INACTIVE">Nonaktif</option>
              <option value="ALL">Semua</option>
            </select>
          </div>
          <Button variant="secondary" type="submit" form="employee-search-form">
            Terapkan
          </Button>
        </div>
      </div>
      {departments.isError && (
        <ErrorState
          error={departments.error}
          retry={() => void departments.refetch()}
        />
      )}
      {!deactivating && !resetting && <FormError message={actionError} />}
      {employees.isPending ? (
        <Card>
          <Skeleton />
        </Card>
      ) : employees.isError ? (
        <ErrorState
          error={employees.error}
          retry={() => void employees.refetch()}
        />
      ) : (
        <>
          {employees.data.data.length === 0 ? (
            <EmptyState icon={Users} message="Tidak ada karyawan yang cocok." />
          ) : (
            <>
              <DataTable
                caption="Daftar karyawan"
                sort={sort}
                onSort={onSort}
                columns={[
                  <input
                    type="checkbox"
                    aria-label="Pilih semua karyawan di halaman ini"
                    className={checkClass}
                    disabled={selectable.length === 0}
                    checked={
                      selectable.length > 0 &&
                      selected.length === selectable.length
                    }
                    ref={(input) => {
                      if (input)
                        input.indeterminate =
                          selected.length > 0 &&
                          selected.length < selectable.length;
                    }}
                    onChange={(event) =>
                      select(
                        event.target.checked
                          ? selectable.map((employee) => employee.id)
                          : [],
                      )
                    }
                  />,
                  { label: 'Karyawan', sort: 'name' },
                  { label: 'Email', sort: 'email' },
                  { label: 'Departemen', sort: 'department' },
                  { label: 'Bergabung', sort: 'joinDate' },
                  { label: 'Status', sort: 'status' },
                  'Aksi',
                ]}
              >
                {employees.data.data.map((employee) => (
                  <tr
                    key={employee.id}
                    className={isSelected(employee) ? 'bg-subtle' : undefined}
                  >
                    <td className="w-10">
                      {employee.role !== 'HR_ADMIN' && (
                        <input
                          type="checkbox"
                          aria-label={`Pilih ${employee.fullName}`}
                          className={checkClass}
                          checked={isSelected(employee)}
                          onChange={() => toggle(employee)}
                        />
                      )}
                    </td>
                    <th scope="row" className="min-w-48">
                      {identity(employee)}
                    </th>
                    <td className="min-w-48 break-all">{employee.workEmail}</td>
                    <td className="min-w-44">
                      <p>{employee.department.name}</p>
                      <p className="text-xs text-secondary">
                        {employee.jobTitle}
                      </p>
                    </td>
                    <td className="whitespace-nowrap">{joinDate(employee)}</td>
                    <td>
                      <StatusBadge status={employee.status} />
                    </td>
                    <td>{actions(employee, 'sm')}</td>
                  </tr>
                ))}
              </DataTable>
              <div className="space-y-3 md:hidden">
                {employees.data.data.map((employee) => (
                  <Card
                    as="article"
                    aria-label={employee.fullName}
                    key={employee.id}
                    className="space-y-4 p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      {identity(employee)}
                      <StatusBadge status={employee.status} />
                    </div>
                    <dl className="grid grid-cols-2 gap-3 text-sm">
                      {[
                        ['Email', employee.workEmail],
                        ['Departemen', employee.department.name],
                        ['Jabatan', employee.jobTitle],
                        ['Bergabung', joinDate(employee)],
                      ].map(([label, text]) => (
                        <div key={label}>
                          <dt className="text-xs text-secondary">{label}</dt>
                          <dd className="mt-1 break-words">{text}</dd>
                        </div>
                      ))}
                    </dl>
                    {actions(employee, 'md')}
                  </Card>
                ))}
              </div>
            </>
          )}
          <Pagination
            label="Halaman karyawan"
            page={page}
            totalPages={employees.data.meta.totalPages}
            total={employees.data.meta.total}
            limit={employees.data.meta.limit}
            onPage={(next) =>
              setParams((previous) => {
                const updated = new URLSearchParams(previous);
                updated.set('halaman', String(next));
                return updated;
              })
            }
          />
        </>
      )}
      {selected.length > 0 && (
        <>
          {/* Keeps the pagination clear of the floating bar. */}
          <div className="hidden h-16 md:block" aria-hidden="true" />
          <section
            aria-label="Aksi karyawan terpilih"
            className="pointer-events-none fixed inset-x-0 bottom-6 z-20 hidden justify-center md:flex"
          >
            <div className="pointer-events-auto flex items-center gap-1 rounded-xl bg-text p-1.5 pl-4 text-sm text-white shadow-sm">
              <span className="pr-2 tabular-nums" aria-live="polite">
                Dipilih: {selected.length}
              </span>
              <span className="h-5 w-px bg-white/20" aria-hidden="true" />
              <button
                type="button"
                className={barButton}
                disabled={selected.length !== 1 || !departments.data || pending}
                title={
                  selected.length === 1 ? undefined : 'Pilih satu karyawan'
                }
                onClick={() => setForm(selected[0])}
              >
                <Pencil size={16} aria-hidden="true" />
                Ubah
              </button>
              <span className="h-5 w-px bg-white/20" aria-hidden="true" />
              <button
                type="button"
                className={barButton}
                disabled={
                  pending ||
                  !selected.some((employee) => employee.status === 'ACTIVE')
                }
                onClick={() => {
                  setActionError(undefined);
                  setDeactivating(
                    selected.filter((employee) => employee.status === 'ACTIVE'),
                  );
                }}
              >
                <UserMinus size={16} aria-hidden="true" />
                Nonaktifkan
              </button>
              <button
                type="button"
                className="ml-1 min-h-9 rounded-lg bg-white px-3 font-semibold text-primary hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                onClick={() => select([])}
              >
                Batal
              </button>
            </div>
          </section>
        </>
      )}
      {form && departments.data && (
        <EmployeeForm
          employee={form === 'create' ? undefined : form}
          departments={departments.data}
          onClose={() => setForm(undefined)}
          onSaved={saved}
        />
      )}
      {created && (
        <CredentialsDialog
          created={created}
          onClose={() => setCreated(undefined)}
        />
      )}
      {resetting && (
        <EmployeeDialog
          title={`Reset kata sandi ${resetting.fullName}?`}
          pending={pending}
          onClose={closeReset}
        >
          <p className="text-sm text-secondary">
            Sesi karyawan berakhir segera dan kata sandi sementara baru wajib
            diganti saat masuk berikutnya.
          </p>
          <div className="mt-4">
            <FormError message={actionError} />
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="secondary" disabled={pending} onClick={closeReset}>
              Batal
            </Button>
            <Button
              disabled={pending}
              onClick={() => void resetPassword(resetting)}
            >
              Reset kata sandi
            </Button>
          </div>
        </EmployeeDialog>
      )}
      {deactivating && (
        <EmployeeDialog
          title={
            deactivating.length === 1
              ? `Nonaktifkan ${deactivating[0]!.fullName}?`
              : `Nonaktifkan ${deactivating.length} karyawan?`
          }
          pending={pending}
          onClose={() => {
            setDeactivating(undefined);
            setActionError(undefined);
          }}
        >
          <p className="text-sm text-secondary">
            Sesi karyawan berakhir segera. Riwayat absensi tetap disimpan.
          </p>
          <div className="mt-4">
            <FormError message={actionError} />
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => {
                setDeactivating(undefined);
                setActionError(undefined);
              }}
            >
              Batal
            </Button>
            <Button
              disabled={pending}
              onClick={() => void deactivate(deactivating)}
            >
              <UserMinus size={16} aria-hidden="true" />
              {pending ? 'Menonaktifkan…' : 'Nonaktifkan'}
            </Button>
          </div>
        </EmployeeDialog>
      )}
    </>
  );
}
