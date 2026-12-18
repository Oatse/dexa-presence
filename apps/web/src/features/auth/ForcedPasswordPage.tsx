import { useNavigate } from 'react-router';
import { Wordmark } from '../../components/shared/Wordmark';
import { ChangePasswordForm } from '../profile/ChangePasswordForm';
import { LogoutButton } from '../profile/LogoutButton';

export function ForcedPasswordPage() {
  const navigate = useNavigate();
  return (
    <main className="mx-auto max-w-xl px-5 py-12">
      <Wordmark />
      <section className="my-8 rounded-xl border border-border bg-surface p-6">
        <h1>Ganti kata sandi</h1>
        <p className="mt-2 text-secondary">
          Untuk keamanan akun, ubah kata sandi sebelum melanjutkan.
        </p>
        <ChangePasswordForm
          onSuccess={() => void navigate('/beranda', { replace: true })}
        />
      </section>
      <LogoutButton />
    </main>
  );
}
