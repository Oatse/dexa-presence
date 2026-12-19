import { useEffect, useRef, useState } from 'react';
import {
  PanelLeftClose,
  PanelLeftOpen,
  ChevronsUpDown,
  ClipboardList,
  House,
  Users,
  ChartNoAxesCombined,
  UserRound,
} from 'lucide-react';
import { NavLink, Outlet } from 'react-router';
import { useSession } from '../app/session';
import { Avatar } from '../components/ui/avatar';
import { Wordmark } from '../components/shared/Wordmark';
import { LogoutButton } from '../features/profile/LogoutButton';

// Group order keeps the link order identical on the mobile tab bar.
const groups = [
  {
    title: 'Menu',
    hr: false,
    items: [
      { path: '/beranda', label: 'Beranda', icon: House },
      { path: '/riwayat', label: 'Riwayat', icon: ClipboardList },
    ],
  },
  {
    title: 'Admin',
    hr: true,
    items: [
      { path: '/karyawan', label: 'Data Karyawan', icon: Users },
      { path: '/monitoring', label: 'Monitoring', icon: ChartNoAxesCombined },
    ],
  },
  {
    title: 'Akun',
    hr: false,
    items: [{ path: '/profil', label: 'Profil', icon: UserRound }],
  },
];

export function AppShell() {
  const { data: session } = useSession();
  const isHr = session?.role === 'HR_ADMIN';
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('sidebar-collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [accountOpen, setAccountOpen] = useState(false);
  const account = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!accountOpen) return;
    account.current
      ?.querySelector<HTMLButtonElement>('#account-popover button')
      ?.focus();
    function close() {
      setAccountOpen(false);
      trigger.current?.focus();
    }
    function outside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !account.current?.contains(event.target)
      ) {
        event.preventDefault();
        close();
      }
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [accountOpen]);
  return (
    <div className="min-h-dvh bg-surface md:bg-canvas">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-surface focus:p-4 focus:shadow-sm"
      >
        Langsung ke konten
      </a>
      {/* One nav serves both layouts: sidebar from md, bottom tab bar below. */}
      <div
        className={`contents md:fixed md:inset-y-0 md:left-0 md:flex md:flex-col ${collapsed ? 'md:w-16' : 'md:w-60'}`}
      >
        <div
          className={`hidden items-center py-5 md:flex ${collapsed ? 'justify-center' : 'justify-between gap-2 pl-5 pr-2'}`}
        >
          {!collapsed && <Wordmark />}
          <button
            type="button"
            aria-label={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
            title={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
            aria-expanded={!collapsed}
            aria-controls="sidebar-navigation"
            className="flex size-10 shrink-0 items-center justify-center rounded-lg text-secondary hover:bg-neutral-soft"
            onClick={() => {
              const next = !collapsed;
              setCollapsed(next);
              try {
                localStorage.setItem('sidebar-collapsed', String(next));
              } catch {
                // Navigation still works when browser storage is unavailable.
              }
            }}
          >
            {collapsed ? (
              <PanelLeftOpen size={18} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={18} aria-hidden="true" />
            )}
          </button>
        </div>
        <nav
          id="sidebar-navigation"
          aria-label="Navigasi utama"
          className="flex max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-20 max-md:border-t max-md:border-border max-md:bg-surface max-md:pb-[env(safe-area-inset-bottom)] md:flex-1 md:flex-col md:gap-6 md:overflow-y-auto md:px-2 md:pt-2"
        >
          {groups
            .filter(
              (group) =>
                (!group.hr || isHr) &&
                (!session?.mustChangePassword || group.title === 'Akun'),
            )
            .map((group) => (
              <div
                key={group.title}
                className="contents md:flex md:flex-col md:gap-1"
              >
                <p
                  className={`hidden px-3 pb-1 text-[11px] font-medium text-muted ${collapsed ? '' : 'md:block'}`}
                >
                  {group.title}
                </p>
                {group.items.map(({ path, label, icon: Icon }) => (
                  <NavLink
                    key={path}
                    to={path}
                    aria-label={label}
                    title={collapsed ? label : undefined}
                    className={({ isActive }) =>
                      `flex font-medium transition-colors max-md:min-h-16 max-md:min-w-0 max-md:flex-1 max-md:flex-col max-md:items-center max-md:gap-1 max-md:px-0.5 max-md:pt-2.5 max-md:pb-2 max-md:text-center max-md:text-[11px] max-md:leading-tight md:min-h-10 md:items-center md:gap-3 md:rounded-lg md:px-3 md:text-[13px] ${collapsed ? 'md:justify-center md:px-0' : ''} ${isActive ? 'text-primary md:bg-primary-soft md:font-semibold' : 'text-secondary hover:text-text md:hover:bg-subtle'}`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span
                          className={`flex items-center justify-center max-md:h-7 max-md:w-12 max-md:rounded-full max-md:transition-colors ${isActive ? 'max-md:bg-primary-soft' : ''}`}
                        >
                          <Icon
                            size={20}
                            strokeWidth={isActive ? 2.25 : 1.75}
                            aria-hidden="true"
                            className="md:size-[18px]"
                          />
                        </span>
                        <span className={collapsed ? 'md:hidden' : undefined}>
                          {label}
                        </span>
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            ))}
        </nav>
        {session && (
          <div
            ref={account}
            className="relative hidden p-2 md:block"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget))
                setAccountOpen(false);
            }}
          >
            {accountOpen && (
              <div
                id="account-popover"
                role="group"
                aria-label="Menu akun"
                className={`absolute bottom-full z-30 mb-2 w-52 rounded-xl border border-border bg-surface p-1.5 shadow-sm ${collapsed ? 'left-2' : 'inset-x-2 w-auto'}`}
              >
                <LogoutButton
                  className="w-full justify-start"
                  variant="ghost"
                />
              </div>
            )}
            <button
              ref={trigger}
              type="button"
              aria-label={`Menu akun ${session.fullName}`}
              title={collapsed ? session.fullName : undefined}
              aria-expanded={accountOpen}
              aria-controls={accountOpen ? 'account-popover' : undefined}
              onClick={() => setAccountOpen(!accountOpen)}
              className={`flex min-h-12 w-full items-center rounded-lg text-left hover:bg-neutral-soft ${collapsed ? 'justify-center' : 'gap-2 px-2 py-2'}`}
            >
              <Avatar name={session.fullName} />
              {!collapsed && (
                <>
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block truncate text-[13px] font-semibold">
                      {session.fullName}
                    </span>
                    <span className="mt-1 block truncate text-xs text-muted tabular-nums">
                      {session.nik} · {isHr ? 'HR Admin' : 'Karyawan'}
                    </span>
                  </span>
                  <ChevronsUpDown
                    size={14}
                    className="shrink-0 text-muted"
                    aria-hidden="true"
                  />
                </>
              )}
            </button>
          </div>
        )}
      </div>
      <header className="sticky top-0 z-10 border-b border-border bg-surface px-5 py-3 md:hidden">
        <Wordmark />
      </header>
      <main
        id="main"
        tabIndex={-1}
        className={`min-w-0 bg-surface px-5 pt-6 pb-28 outline-none md:my-3 md:mr-3 md:min-h-[calc(100dvh-1.5rem)] md:rounded-2xl md:border md:border-border md:px-8 md:py-7 ${collapsed ? 'md:ml-16' : 'md:ml-60'}`}
      >
        <div className="min-w-0">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
