import { useSession } from '../../app/session';
import { Card } from '../../components/ui/card';
import { PageHeader } from '../../components/shared/PageHeader';
import { ChangePasswordForm } from './ChangePasswordForm';
import { LogoutButton } from './LogoutButton';

export function ProfilePage() {
  const { data: session } = useSession();
  const role = session?.role === 'HR_ADMIN' ? 'HR Admin' : 'Karyawan';
  return (
    <>
      <PageHeader title="Profil & Keamanan" />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Card aria-labelledby="identity-title" className="p-6">
          <h2 id="identity-title" className="text-base font-semibold">
            Identitas Anda
          </h2>
          <dl className="mt-4 divide-y divide-divider border-t border-divider text-sm">
            {[
              ['Nama', session?.fullName],
              ['NIK', session?.nik],
              ['Peran', role],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 py-3">
                <dt className="text-secondary">{label}</dt>
                <dd className="truncate font-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-2 border-t border-divider pt-5">
            <LogoutButton />
          </div>
        </Card>
        <Card aria-labelledby="password-title" className="p-6">
          <h2 id="password-title" className="text-base font-semibold">
            Ubah kata sandi
          </h2>
          <ChangePasswordForm />
        </Card>
      </div>
    </>
  );
}
