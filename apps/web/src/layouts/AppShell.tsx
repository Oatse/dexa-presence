import {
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
  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-surface focus:p-4 focus:shadow-sm"
      >
        Langsung ke konten
      </a>
      {/* One nav serves both layouts: sidebar from md, bottom tab bar below. */}
      <div className="contents md:fixed md:inset-y-0 md:left-0 md:flex md:w-64 md:flex-col md:border-r md:border-border md:bg-surface">
        <div className="hidden px-5 pt-6 pb-5 md:block">
          <Wordmark />
        </div>
        <nav
          aria-label="Navigasi utama"
          className="flex max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-20 max-md:border-t max-md:border-border max-md:bg-surface max-md:pb-[env(safe-area-inset-bottom)] md:flex-1 md:flex-col md:gap-6 md:overflow-y-auto md:px-3 md:pt-2"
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
                <p className="hidden px-3 pb-1 text-[11px] font-semibold tracking-wider text-muted uppercase md:block">
                  {group.title}
                </p>
                {group.items.map(({ path, label, icon: Icon }) => (
                  <NavLink
                    key={path}
                    to={path}
                    className={({ isActive }) =>
                      `flex font-medium transition-colors max-md:min-h-16 max-md:min-w-0 max-md:flex-1 max-md:flex-col max-md:items-center max-md:gap-1 max-md:px-0.5 max-md:pt-2.5 max-md:pb-2 max-md:text-center max-md:text-[11px] max-md:leading-tight md:min-h-10 md:items-center md:gap-3 md:rounded-lg md:px-3 md:text-sm ${isActive ? 'text-primary md:bg-primary-soft md:font-semibold' : 'text-secondary hover:text-text md:hover:bg-subtle'}`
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
                        <span>{label}</span>
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            ))}
        </nav>
        {session && (
          <div className="hidden items-center gap-3 border-t border-border p-4 md:flex">
            <Avatar name={session.fullName} />
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold">
                {session.fullName}
              </p>
              <p className="mt-0.5 truncate text-xs text-muted tabular-nums">
                {session.nik} · {isHr ? 'HR Admin' : 'Karyawan'}
              </p>
            </div>
          </div>
        )}
      </div>
      <header className="sticky top-0 z-10 border-b border-border bg-surface px-5 py-3 md:hidden">
        <Wordmark />
      </header>
      <main
        id="main"
        tabIndex={-1}
        className="px-5 pt-6 pb-28 outline-none md:ml-64 md:px-10 md:py-10"
      >
        <div className="mx-auto max-w-6xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
