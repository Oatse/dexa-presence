import { QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  render,
  screen,
  waitFor,
  within,
  fireEvent,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import type { Department, Employee, EmployeeCreated } from '@dexa/contracts';
import { toast } from 'sonner';
import { queryClient } from '../../lib/api';
import { EmployeesPage } from './EmployeesPage';

const department: Department = {
  id: '00000000-0000-4000-8000-000000000001',
  code: 'ENG',
  name: 'Teknologi',
};
const employee: Employee = {
  id: 'employee-id',
  nik: 'EMP-000042',
  fullName: 'Karyawan Uji',
  workEmail: 'uji@example.com',
  department,
  jobTitle: 'Engineer',
  joinDate: '2026-12-01',
  status: 'ACTIVE',
  role: 'EMPLOYEE',
  deactivatedAt: null,
};
const credentials: EmployeeCreated = {
  employee,
  temporaryPassword: 'Synthetic-Temporary-42!',
};
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status });
function mockApi(
  rows: Employee[] = [employee],
  mutation: (path: string, options: RequestInit) => Promise<Response> = () =>
    Promise.resolve(json(credentials, 201)),
) {
  const fetchMock = vi.fn(async (path: string, options: RequestInit = {}) => {
    if (options.method && options.method !== 'GET')
      return mutation(path, options);
    if (path === '/api/v1/departments') return json([department]);
    return json({
      data: rows,
      meta: { page: 1, limit: 10, total: rows.length, totalPages: 3 },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
function Location() {
  return <output aria-label="Lokasi">{useLocation().search}</output>;
}
function show(path = '/karyawan') {
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <EmployeesPage />
        <Location />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
async function row() {
  return within(await screen.findByRole('table')).getAllByRole('row')[1]!;
}
async function createForm() {
  await screen.findByRole('table');
  await userEvent.click(
    screen.getByRole('button', { name: 'Tambah karyawan' }),
  );
  return screen.getByRole('dialog', { name: 'Tambah karyawan' });
}
async function fill(dialog: HTMLElement) {
  await userEvent.type(
    within(dialog).getByLabelText('Nama lengkap'),
    '  Karyawan Baru  ',
  );
  await userEvent.type(
    within(dialog).getByLabelText('Email kerja'),
    '  baru@example.com  ',
  );
  await userEvent.selectOptions(
    within(dialog).getByLabelText('Departemen'),
    department.id,
  );
  await userEvent.type(
    within(dialog).getByLabelText('Jabatan'),
    '  Developer  ',
  );
  fireEvent.change(within(dialog).getByLabelText('Tanggal bergabung'), {
    target: { value: '2026-12-18' },
  });
}
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});
afterEach(() => vi.restoreAllMocks());

it('cycles a sortable header through asc, desc and default, updates aria-sort/URL and clears page selection', async () => {
  const fetchMock = mockApi();
  show('/karyawan?q=Uji&halaman=1');
  const table = await screen.findByRole('table');
  expect(
    within(table)
      .getByRole('columnheader', { name: 'Karyawan' })
      .hasAttribute('aria-sort'),
  ).toBe(false);
  expect(
    within(table)
      .getByRole('columnheader', { name: 'Aksi' })
      .querySelector('button'),
  ).toBeNull();
  await userEvent.click(
    within(table).getByRole('checkbox', { name: 'Pilih Karyawan Uji' }),
  );
  const button = within(table).getByRole('button', {
    name: 'Karyawan',
  });
  button.focus();
  await userEvent.keyboard('{Enter}');
  for (const order of ['asc', 'desc', undefined]) {
    const header = await screen.findByRole('columnheader', {
      name: 'Karyawan',
    });
    expect(header.getAttribute('aria-sort')).toBe(
      order === 'asc' ? 'ascending' : order === 'desc' ? 'descending' : null,
    );
    expect(screen.getByLabelText('Lokasi').textContent).toBe(
      order ? `?q=Uji&urut=name&arah=${order}` : '?q=Uji',
    );
    expect(
      screen.getByRole<HTMLInputElement>('checkbox', {
        name: 'Pilih Karyawan Uji',
      }).checked,
    ).toBe(false);
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/v1/employees?status=ACTIVE&page=1&limit=10&q=Uji${order ? `&sort=name&order=${order}` : ''}`,
        expect.anything(),
      ),
    );
    if (order !== undefined)
      await userEvent.click(within(header).getByRole('button'));
  }
});

it.each([
  ['urut=email&arah=desc', 'descending'],
  ['urut=email', 'ascending'],
  ['urut=unknown&arah=asc', null],
  ['urut=email&arah=invalid', null],
  ['arah=desc', null],
  ['urut=email&urut=name&arah=asc', null],
])('restores or ignores URL sort %s', async (query, direction) => {
  const fetchMock = mockApi();
  show(`/karyawan?${query}`);
  const table = await screen.findByRole('table');
  expect(
    within(table)
      .getByRole('columnheader', { name: 'Email' })
      .getAttribute('aria-sort'),
  ).toBe(direction);
  const path = fetchMock.mock.calls.find(([path]) =>
    path.includes('/employees?'),
  )![0];
  expect(new URL(path, 'http://localhost').searchParams.get('sort')).toBe(
    direction ? 'email' : null,
  );
});

it('renders the directory and sends URL filters, submitting search only on Enter and resetting pages', async () => {
  const fetchMock = mockApi();
  show(`/karyawan?q=Uji&departemen=${department.id}&status=ALL&halaman=2`);
  const table = await screen.findByRole('table');
  for (const text of [
    'Karyawan Uji',
    'EMP-000042',
    'uji@example.com',
    'Teknologi',
    'Engineer',
    '1 Desember 2026',
    'Aktif',
  ])
    expect(within(table).getByText(text)).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledWith(
    `/api/v1/employees?status=ALL&page=2&limit=10&q=Uji&departmentId=${department.id}`,
    expect.anything(),
  );
  const count = fetchMock.mock.calls.length;
  await userEvent.clear(screen.getByLabelText('Cari'));
  await userEvent.type(screen.getByLabelText('Cari'), 'baru');
  expect(fetchMock.mock.calls.length).toBe(count);
  await userEvent.type(screen.getByLabelText('Cari'), '{Enter}');
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/employees?status=ALL&page=1&limit=10&q=baru&departmentId=${department.id}`,
      expect.anything(),
    ),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Berikutnya' }));
  expect(screen.getByLabelText('Lokasi').textContent).toContain('halaman=2');
  await userEvent.selectOptions(screen.getByLabelText('Status'), 'INACTIVE');
  expect(screen.getByLabelText('Lokasi').textContent).not.toContain('halaman');
  await userEvent.selectOptions(screen.getByLabelText('Departemen'), '');
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/employees?status=INACTIVE&page=1&limit=10&q=baru',
      expect.anything(),
    ),
  );
});

it('creates trimmed input, shows credentials once, copies them, and discards them after Selesai and refetch', async () => {
  const fetchMock = mockApi();
  const clipboard = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', {
    ...navigator,
    clipboard: { writeText: clipboard },
  });
  const success = vi.spyOn(toast, 'success');
  show();
  const dialog = await createForm();
  await fill(dialog);
  await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
  const issued = await screen.findByRole('dialog', {
    name: 'Kredensial karyawan',
  });
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/v1/employees',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Karyawan Baru',
        workEmail: 'baru@example.com',
        departmentId: department.id,
        jobTitle: 'Developer',
        joinDate: '2026-12-18',
      }),
    }),
  );
  for (const text of [
    employee.fullName,
    employee.nik,
    employee.workEmail,
    credentials.temporaryPassword,
  ])
    expect(within(issued).getByText(text)).toBeTruthy();
  expect(
    JSON.stringify(
      queryClient
        .getQueryCache()
        .getAll()
        .map((query) => query.state.data),
    ),
  ).not.toContain(credentials.temporaryPassword);
  await userEvent.click(within(issued).getByRole('button', { name: 'Salin' }));
  expect(clipboard).toHaveBeenCalledWith(credentials.temporaryPassword);
  expect(success).toHaveBeenCalledWith('Kata sandi disalin.');
  await userEvent.click(
    within(issued).getByRole('button', { name: 'Selesai' }),
  );
  await act(() => queryClient.invalidateQueries({ queryKey: ['employees'] }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText(credentials.temporaryPassword)).toBeNull();
});

it('handles clipboard failure with manual selection and keeps credentials on Escape', async () => {
  mockApi();
  vi.stubGlobal('navigator', {
    ...navigator,
    clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
  });
  show();
  const form = await createForm();
  await fill(form);
  await userEvent.click(within(form).getByRole('button', { name: 'Simpan' }));
  const dialog = await screen.findByRole('dialog', {
    name: 'Kredensial karyawan',
  });
  await userEvent.click(within(dialog).getByRole('button', { name: 'Salin' }));
  expect(
    await screen.findByText(/Pilih kata sandi lalu salin secara manual/),
  ).toBeTruthy();
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  expect(screen.getByText(credentials.temporaryPassword)).toBeTruthy();
});

it('puts EMAIL_TAKEN on the work email field', async () => {
  mockApi([employee], () =>
    Promise.resolve(json({ code: 'EMAIL_TAKEN' }, 409)),
  );
  show();
  const dialog = await createForm();
  await fill(dialog);
  await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
  expect(
    await within(dialog).findByText(
      'Email kerja sudah digunakan, termasuk oleh karyawan nonaktif.',
    ),
  ).toBeTruthy();
  expect(
    within(dialog).getByLabelText('Email kerja').getAttribute('aria-invalid'),
  ).toBe('true');
  expect(
    screen.queryByRole('dialog', { name: 'Kredensial karyawan' }),
  ).toBeNull();
});

it('validates required fields and email without making a mutation', async () => {
  const mutation = vi.fn();
  mockApi([employee], mutation);
  show();
  const dialog = await createForm();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
  expect((await within(dialog).findAllByRole('alert')).length).toBe(5);
  await fill(dialog);
  await userEvent.clear(within(dialog).getByLabelText('Email kerja'));
  await userEvent.type(within(dialog).getByLabelText('Email kerja'), 'invalid');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
  expect(await within(dialog).findByText('Email tidak valid.')).toBeTruthy();
  expect(mutation).not.toHaveBeenCalled();
});

it('edits only changed fields and prevents closing or resubmitting while pending', async () => {
  let resolve!: (response: Response) => void;
  const mutation = vi.fn(
    () =>
      new Promise<Response>((done) => {
        resolve = done;
      }),
  );
  mockApi([employee], mutation);
  show();
  await userEvent.click(
    within(await row()).getByRole('button', { name: 'Ubah' }),
  );
  const dialog = screen.getByRole('dialog', { name: 'Ubah karyawan' });
  await userEvent.clear(within(dialog).getByLabelText('Jabatan'));
  await userEvent.type(
    within(dialog).getByLabelText('Jabatan'),
    '  Senior Engineer  ',
  );
  await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }));
  expect(mutation).toHaveBeenCalledWith(
    `/api/v1/employees/${employee.id}`,
    expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ jobTitle: 'Senior Engineer' }),
    }),
  );
  expect(
    within(dialog).getByRole('button', { name: 'Menyimpan…' }),
  ).toHaveProperty('disabled', true);
  expect(within(dialog).getByRole('button', { name: 'Batal' })).toHaveProperty(
    'disabled',
    true,
  );
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  expect(screen.getByRole('dialog')).toBe(dialog);
  act(() => resolve(json(employee)));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('does not patch when edit values are unchanged', async () => {
  const mutation = vi.fn();
  mockApi([employee], mutation);
  show();
  await userEvent.click(
    within(await row()).getByRole('button', { name: 'Ubah' }),
  );
  await userEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Simpan' }),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(mutation).not.toHaveBeenCalled();
});

it('shows Admin without actions on HR_ADMIN rows', async () => {
  mockApi([{ ...employee, role: 'HR_ADMIN' }]);
  show();
  const admin = within(await row());
  expect(admin.getByText('Admin')).toBeTruthy();
  expect(admin.queryByRole('button')).toBeNull();
  expect(within(screen.getByRole('article')).queryByRole('button')).toBeNull();
});

it('requires confirmation for deactivation and keeps the dialog available to retry a failure', async () => {
  const mutation = vi
    .fn()
    .mockResolvedValueOnce(json({ code: 'UPSTREAM_UNAVAILABLE' }, 503))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  mockApi([employee], mutation);
  show();
  await userEvent.click(within(await row()).getByText('Lainnya'));
  await userEvent.click(
    within(await row()).getByRole('button', { name: 'Nonaktifkan' }),
  );
  expect(mutation).not.toHaveBeenCalled();
  await userEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Batal' }),
  );
  expect(mutation).not.toHaveBeenCalled();
  await userEvent.click(within(await row()).getByText('Lainnya'));
  await userEvent.click(
    within(await row()).getByRole('button', { name: 'Nonaktifkan' }),
  );
  const dialog = screen.getByRole('dialog', {
    name: `Nonaktifkan ${employee.fullName}?`,
  });
  expect(
    within(dialog).getByText(/Sesi karyawan berakhir segera/),
  ).toBeTruthy();
  await userEvent.click(
    within(dialog).getByRole('button', { name: 'Nonaktifkan' }),
  );
  expect(
    await within(dialog).findByText(/Layanan sedang tidak tersedia/),
  ).toBeTruthy();
  await userEvent.click(
    within(dialog).getByRole('button', { name: 'Nonaktifkan' }),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(mutation).toHaveBeenLastCalledWith(
    `/api/v1/employees/${employee.id}`,
    expect.objectContaining({ method: 'DELETE' }),
  );
});

it('selects rows for a bulk action bar that edits one and deactivates only the active ones', async () => {
  const second = { ...employee, id: 'second-id', fullName: 'Kedua Uji' };
  const inactive = {
    ...employee,
    id: 'inactive-id',
    fullName: 'Nonaktif Uji',
    status: 'INACTIVE' as const,
  };
  const admin = { ...employee, id: 'admin-id', role: 'HR_ADMIN' as const };
  const mutation = vi.fn<(path: string) => Promise<Response>>(() =>
    Promise.resolve(new Response(null, { status: 204 })),
  );
  mockApi([employee, second, inactive, admin], mutation);
  show('/karyawan?status=ALL');
  const table = await screen.findByRole('table');
  expect(within(table).getAllByRole('checkbox')).toHaveLength(4);
  expect(
    screen.queryByRole('region', { name: 'Aksi karyawan terpilih' }),
  ).toBeNull();

  await userEvent.click(
    screen.getByRole('checkbox', { name: 'Pilih Karyawan Uji' }),
  );
  const bar = screen.getByRole('region', { name: 'Aksi karyawan terpilih' });
  const all = screen.getByRole<HTMLInputElement>('checkbox', {
    name: 'Pilih semua karyawan di halaman ini',
  });
  expect(within(bar).getByText('Dipilih: 1')).toBeTruthy();
  expect(all.indeterminate).toBe(true);
  await userEvent.click(within(bar).getByRole('button', { name: 'Ubah' }));
  await userEvent.click(
    within(screen.getByRole('dialog', { name: 'Ubah karyawan' })).getByRole(
      'button',
      { name: 'Batal' },
    ),
  );

  await userEvent.click(all);
  expect(within(bar).getByText('Dipilih: 3')).toBeTruthy();
  expect(
    within(bar).getByRole<HTMLButtonElement>('button', { name: 'Ubah' })
      .disabled,
  ).toBe(true);
  await userEvent.click(
    within(bar).getByRole('button', { name: 'Nonaktifkan' }),
  );
  const dialog = screen.getByRole('dialog', {
    name: 'Nonaktifkan 2 karyawan?',
  });
  await userEvent.click(
    within(dialog).getByRole('button', { name: 'Nonaktifkan' }),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(mutation.mock.calls.map(([path]) => path)).toEqual([
    `/api/v1/employees/${employee.id}`,
    `/api/v1/employees/${second.id}`,
  ]);
  expect(
    screen.queryByRole('region', { name: 'Aksi karyawan terpilih' }),
  ).toBeNull();

  await userEvent.click(
    screen.getByRole('checkbox', { name: 'Pilih Kedua Uji' }),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Batal' }));
  expect(
    screen.queryByRole('region', { name: 'Aksi karyawan terpilih' }),
  ).toBeNull();
});

it('reactivates inactive employees directly and refreshes the directory', async () => {
  const fetchMock = mockApi([{ ...employee, status: 'INACTIVE' }], () =>
    Promise.resolve(json(employee)),
  );
  const success = vi.spyOn(toast, 'success');
  show('/karyawan?status=INACTIVE');
  expect(within(await row()).queryByText('Reset kata sandi')).toBeNull();
  expect(
    within(screen.getByRole('article')).queryByText('Reset kata sandi'),
  ).toBeNull();
  await userEvent.click(within(await row()).getByText('Lainnya'));
  await userEvent.click(
    within(await row()).getByRole('button', { name: 'Aktifkan' }),
  );
  await waitFor(() =>
    expect(success).toHaveBeenCalledWith('Karyawan berhasil diaktifkan.'),
  );
  expect(fetchMock).toHaveBeenCalledWith(
    `/api/v1/employees/${employee.id}/activate`,
    expect.objectContaining({ method: 'POST' }),
  );
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.filter(([path]) => path.includes('/employees?'))
        .length,
    ).toBe(2),
  );
});

it('shows loading, retry and empty states with ACTIVE as the default', async () => {
  const fetchMock = vi.fn((path: string) =>
    Promise.resolve(
      path === '/api/v1/departments'
        ? json([department])
        : json({ code: 'UPSTREAM_UNAVAILABLE' }, 503),
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  show('/karyawan?halaman=invalid');
  expect(screen.queryByRole('table')).toBeNull();
  const retry = await screen.findByRole('button', { name: 'Coba lagi' });
  fetchMock.mockImplementation((path: string) =>
    Promise.resolve(
      path === '/api/v1/departments'
        ? json([department])
        : json({
            data: [],
            meta: { page: 1, limit: 10, total: 0, totalPages: 0 },
          }),
    ),
  );
  await userEvent.click(retry);
  expect(
    await screen.findByText('Tidak ada karyawan yang cocok.'),
  ).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/v1/employees?status=ACTIVE&page=1&limit=10',
    expect.anything(),
  );
});

it('confirms reset, posts once, keeps credentials on Escape and drops them on Selesai', async () => {
  const mutation = vi.fn().mockResolvedValue(json(credentials));
  const fetchMock = mockApi([employee], mutation);
  const success = vi.spyOn(toast, 'success');
  show();
  await userEvent.click(within(await row()).getByText('Lainnya'));
  await userEvent.click(
    within(await row()).getByRole('button', { name: 'Reset kata sandi' }),
  );
  let confirm = screen.getByRole('dialog', {
    name: `Reset kata sandi ${employee.fullName}?`,
  });
  expect(mutation).not.toHaveBeenCalled();
  // Focus moved to the menu summary, so the closing dialog hands it back there.
  expect(document.activeElement?.textContent).toBe('Lainnya');
  await userEvent.click(within(confirm).getByRole('button', { name: 'Batal' }));
  expect(mutation).not.toHaveBeenCalled();
  await userEvent.click(
    within(screen.getByRole('article')).getByText('Lainnya'),
  );
  await userEvent.click(
    within(screen.getByRole('article')).getByRole('button', {
      name: 'Reset kata sandi',
    }),
  );
  confirm = screen.getByRole('dialog');
  await userEvent.click(
    within(confirm).getByRole('button', { name: 'Reset kata sandi' }),
  );
  const issued = await screen.findByRole('dialog', {
    name: 'Kredensial karyawan',
  });
  expect(mutation).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledWith(
    `/api/v1/employees/${employee.id}/reset-password`,
    expect.objectContaining({ method: 'POST' }),
  );
  expect(success).toHaveBeenCalledWith('Kata sandi berhasil direset.');
  fireEvent(issued, new Event('cancel', { cancelable: true }));
  expect(within(issued).getByText(credentials.temporaryPassword)).toBeTruthy();
  expect(
    JSON.stringify(
      queryClient
        .getQueryCache()
        .getAll()
        .map((q) => q.state.data),
    ),
  ).not.toContain(credentials.temporaryPassword);
  await userEvent.click(
    within(issued).getByRole('button', { name: 'Selesai' }),
  );
  await act(() => queryClient.invalidateQueries({ queryKey: ['employees'] }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText(credentials.temporaryPassword)).toBeNull();
});

it('closes secondary actions on Escape and outside pointer clicks', async () => {
  mockApi();
  show();
  const summary = within(await row()).getByText('Lainnya');
  const details = summary.closest('details')!;
  await userEvent.click(summary);
  expect(details.open).toBe(true);
  await userEvent.keyboard('{Escape}');
  expect(details.open).toBe(false);
  await userEvent.click(summary);
  await userEvent.click(screen.getByLabelText('Cari'));
  expect(details.open).toBe(false);
});

it.each(['above', 'below'])(
  'closes secondary actions when their row scrolls %s the viewport',
  async (direction) => {
    mockApi();
    show();
    const summary = within(await row()).getByText('Lainnya');
    const details = summary.closest('details')!;
    const rect = vi.spyOn(details, 'getBoundingClientRect');
    rect.mockReturnValue(new DOMRect(200, 100, 80, 40));
    await userEvent.click(summary);
    fireEvent.scroll(window);
    expect(details.open).toBe(true);
    expect(details.querySelector('div')!.style.top).toBe('144px');

    rect.mockReturnValue(
      new DOMRect(200, direction === 'above' ? -41 : innerHeight + 1, 80, 40),
    );
    fireEvent.scroll(window);
    expect(details.open).toBe(false);
  },
);
