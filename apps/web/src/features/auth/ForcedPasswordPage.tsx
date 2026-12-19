import { Link, useNavigate } from 'react-router';
import { Wordmark } from '../../components/shared/Wordmark';
import { Card } from '../../components/ui/card';
import { ChangePasswordForm } from '../profile/ChangePasswordForm';
import { LogoutButton } from '../profile/LogoutButton';
import { ContourBackground } from './ContourBackground';

export function ForcedPasswordPage() {
  const navigate = useNavigate();
  return (
    <main className="relative isolate flex min-h-dvh items-center justify-center px-5 py-12 sm:py-16">
      <ContourBackground />
      <div className="w-full max-w-xl">
        <Wordmark />
        <Card className="my-8 p-6 sm:p-8">
          <h1>Ganti kata sandi</h1>
          <p className="mt-2 text-sm text-secondary">
            Untuk keamanan akun, ubah kata sandi sebelum melanjutkan.
          </p>
          <ChangePasswordForm
            onSuccess={() => void navigate('/beranda', { replace: true })}
          />
        </Card>
        <Link
          to="/profil"
          className="mr-4 inline-flex min-h-11 items-center text-sm font-medium text-secondary underline underline-offset-4"
        >
          Profil
        </Link>
        <LogoutButton />
      </div>
    </main>
  );
}
