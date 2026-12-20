import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { meKey, queryClient } from '../lib/api';
import { AppShell } from './AppShell';

function mount() {
  queryClient.setQueryData(meKey, {
    fullName: 'Pengguna Uji',
    joinDate: '2020-01-01',
    nik: 'EMP-000001',
    role: 'HR_ADMIN',
    employeeId: 'synthetic-id',
    csrfToken: 'synthetic-csrf',
    mustChangePassword: false,
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/profil']}>
        <AppShell />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

it('toggles the rail with the keyboard, persists it and labels selected links', async () => {
  const first = mount();
  const toggle = screen.getByRole('button', { name: 'Ciutkan sidebar' });
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  toggle.focus();
  await userEvent.keyboard('{Enter}');
  expect(
    screen
      .getByRole('button', { name: 'Perluas sidebar' })
      .getAttribute('aria-expanded'),
  ).toBe('false');
  expect(localStorage.getItem('sidebar-collapsed')).toBe('true');
  const profile = screen.getByRole('link', { name: 'Profil' });
  expect(profile.getAttribute('title')).toBe('Profil');
  expect(profile.getAttribute('aria-current')).toBe('page');
  first.unmount();
  mount();
  await userEvent.click(
    screen.getByRole('button', { name: 'Perluas sidebar' }),
  );
  expect(localStorage.getItem('sidebar-collapsed')).toBe('false');
});

it('keeps the sidebar operable when browser storage is blocked', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  mount();
  await userEvent.click(
    screen.getByRole('button', { name: 'Ciutkan sidebar' }),
  );
  expect(screen.getByRole('button', { name: 'Perluas sidebar' })).toBeTruthy();
});

it.each([false, true])(
  'opens account actions and restores focus after Escape and outside click (collapsed=%s)',
  async (collapsed) => {
    localStorage.setItem('sidebar-collapsed', String(collapsed));
    mount();
    const trigger = screen.getByRole('button', {
      name: 'Menu akun Pengguna Uji',
    });
    trigger.focus();
    await userEvent.keyboard(' ');
    const actions = screen.getByRole('group', { name: 'Menu akun' });
    expect(within(actions).getByRole('button', { name: 'Keluar' })).toBe(
      document.activeElement,
    );
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('group', { name: 'Menu akun' })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    await userEvent.click(trigger);
    fireEvent.pointerDown(screen.getByRole('main'));
    expect(screen.queryByRole('group', { name: 'Menu akun' })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  },
);

it('uses the existing logout cleanup from the account popover', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
  mount();
  queryClient.setQueryData(['private'], 'private data');
  await userEvent.click(
    screen.getByRole('button', { name: 'Menu akun Pengguna Uji' }),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Keluar' }));
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/v1/auth/logout',
    expect.objectContaining({ method: 'POST' }),
  );
  expect(queryClient.getQueryData(['private'])).toBeUndefined();
  expect(queryClient.getQueryData(meKey)).toBeNull();
});
