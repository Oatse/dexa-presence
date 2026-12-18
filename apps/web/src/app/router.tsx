import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { useSession } from './session';
import { Skeleton } from '../components/ui/skeleton';
import { ErrorState } from '../components/shared/ErrorState';
import { AppShell } from '../layouts/AppShell';
import { LoginPage } from '../features/auth/LoginPage';
import { ForcedPasswordPage } from '../features/auth/ForcedPasswordPage';
import { ProfilePage } from '../features/profile/ProfilePage';
import { HistoryPage } from '../features/attendance/HistoryPage';
import { HomePage } from '../features/attendance/HomePage';
import { EmployeesPage } from '../features/employees/EmployeesPage';
import { MonitoringPage } from '../features/monitoring/MonitoringPage';

function SessionGuard() {
  const { data: session, isPending, error, refetch } = useSession();
  const location = useLocation();
  if (isPending)
    return (
      <main>
        <Skeleton />
      </main>
    );
  if (error)
    return (
      <main className="flex min-h-dvh items-center justify-center p-5">
        <ErrorState error={error} retry={() => void refetch()} />
      </main>
    );
  if (!session)
    return location.pathname === '/masuk' ? (
      <LoginPage />
    ) : (
      <Navigate
        to={`/masuk?tujuan=${encodeURIComponent(location.pathname + location.search)}`}
        replace
      />
    );
  if (session.mustChangePassword && location.pathname !== '/profil')
    return location.pathname === '/ganti-password' ? (
      <ForcedPasswordPage />
    ) : (
      <Navigate to="/ganti-password" replace />
    );
  if (location.pathname === '/masuk') {
    const target = new URLSearchParams(location.search).get('tujuan');
    return (
      <Navigate
        to={
          target &&
          /^\/(?:beranda|riwayat|profil|karyawan|monitoring)(?:\?|$)/.test(
            target,
          )
            ? target
            : '/beranda'
        }
        replace
      />
    );
  }
  if (location.pathname === '/ganti-password')
    return <Navigate to="/beranda" replace />;
  return <Outlet />;
}
function HrGuard() {
  const { data: session } = useSession();
  return session?.role === 'HR_ADMIN' ? (
    <Outlet />
  ) : (
    <Navigate to="/beranda" replace />
  );
}
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<SessionGuard />}>
        <Route path="/masuk" element={<LoginPage />} />
        <Route path="/ganti-password" element={<ForcedPasswordPage />} />
        <Route element={<AppShell />}>
          <Route path="/beranda" element={<HomePage />} />
          <Route path="/riwayat" element={<HistoryPage />} />
          <Route path="/profil" element={<ProfilePage />} />
          <Route element={<HrGuard />}>
            <Route path="/karyawan" element={<EmployeesPage />} />
            <Route path="/monitoring" element={<MonitoringPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/beranda" replace />} />
        </Route>
      </Route>
    </Routes>
  );
}
