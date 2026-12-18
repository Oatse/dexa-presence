import {
  ClipboardList,
  House,
  Users,
  ChartNoAxesCombined,
  UserRound,
} from 'lucide-react';
import { NavLink, Outlet } from 'react-router';
import { useSession } from '../app/session';
import { Wordmark } from '../components/shared/Wordmark';

const items = [
  { path: '/beranda', label: 'Beranda', icon: House, hr: false },
  { path: '/riwayat', label: 'Riwayat', icon: ClipboardList, hr: false },
  { path: '/karyawan', label: 'Data Karyawan', icon: Users, hr: true },
  {
    path: '/monitoring',
    label: 'Monitoring',
    icon: ChartNoAxesCombined,
    hr: true,
  },
  { path: '/profil', label: 'Profil', icon: UserRound, hr: false },
];
export function AppShell() {
  const { data: session } = useSession();
  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-surface focus:p-4"
      >
        Langsung ke konten
      </a>
      <aside className="hidden md:fixed md:inset-y-0 md:flex md:w-64 md:flex-col md:border-r md:border-border md:bg-surface md:p-6">
        <Wordmark />
        <div className="mt-auto border-t border-border pt-5">
          <p className="truncate text-sm font-semibold">{session?.fullName}</p>
          <p className="mt-1 text-xs text-secondary tabular-nums">
            {session?.nik}
          </p>
        </div>
      </aside>
      <nav
        aria-label="Navigasi utama"
        className="fixed inset-x-0 bottom-0 z-20 flex justify-around border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:inset-x-auto md:top-28 md:bottom-auto md:left-4 md:w-56 md:flex-col md:gap-2 md:border-0 md:p-0"
      >
        {items
          .filter((item) => !item.hr || session?.role === 'HR_ADMIN')
          .map(({ path, label, icon: Icon }) => (
            <NavLink
              key={path}
              to={path}
              className={({ isActive }) =>
                `flex min-h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg px-1 text-[10px] font-medium md:min-h-11 md:flex-row md:justify-start md:gap-3 md:px-4 md:text-sm ${isActive ? 'bg-primary-soft text-primary underline underline-offset-4' : 'text-secondary hover:bg-canvas'}`
              }
            >
              <Icon size={20} aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
      </nav>
      <header className="border-b border-border bg-surface px-5 py-4 md:hidden">
        <Wordmark />
      </header>
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto max-w-6xl px-5 pt-8 pb-28 md:ml-64 md:px-10 md:py-12"
      >
        <Outlet />
      </main>
    </div>
  );
}
