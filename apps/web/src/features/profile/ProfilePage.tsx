import { useSession } from '../../app/session';
import { ChangePasswordForm } from './ChangePasswordForm';
import { LogoutButton } from './LogoutButton';

export function ProfilePage() {
  const { data: session } = useSession();
  return (
    <>
      <h1>Profil &amp; Keamanan</h1>
      <section className="mt-6 rounded-xl border border-border bg-surface p-6">
        <h2 className="text-lg font-semibold">Identitas Anda</h2>
        <dl className="mt-5 grid gap-5 sm:grid-cols-3">
          <div>
            <dt className="text-sm text-secondary">Nama</dt>
            <dd className="mt-1 font-medium">{session?.fullName}</dd>
          </div>
          <div>
            <dt className="text-sm text-secondary">NIK</dt>
            <dd className="mt-1 font-medium tabular-nums">{session?.nik}</dd>
          </div>
          <div>
            <dt className="text-sm text-secondary">Peran</dt>
            <dd className="mt-1 font-medium">
              {session?.role === 'HR_ADMIN' ? 'HR Admin' : 'Karyawan'}
            </dd>
          </div>
        </dl>
      </section>
      <section className="mt-6 rounded-xl border border-border bg-surface p-6">
        <h2 className="text-lg font-semibold">Ubah kata sandi</h2>
        <ChangePasswordForm />
      </section>
      <section className="mt-6">
        <LogoutButton />
      </section>
    </>
  );
}
