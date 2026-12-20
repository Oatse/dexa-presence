import { useNavigate } from 'react-router';
import { Wordmark } from '../../components/shared/Wordmark';
import { Card } from '../../components/ui/card';
import { ChangePasswordForm } from '../profile/ChangePasswordForm';
import { ContourBackground } from './ContourBackground';

export function ForcedPasswordPage() {
  const navigate = useNavigate();
  return (
    <main className="relative isolate flex min-h-dvh items-center justify-center px-5 py-12 sm:py-16">
      <ContourBackground />
      <div className="w-full max-w-xl">
        <Wordmark />
        <Card className="mt-8 p-6 sm:p-8">
          <h1>Ganti kata sandi</h1>
          <p className="mt-2 text-sm text-secondary">
            Untuk keamanan akun, ubah kata sandi sebelum melanjutkan.
          </p>
          <ChangePasswordForm
            onSuccess={() => void navigate('/beranda', { replace: true })}
          />
        </Card>
      </div>
    </main>
  );
}
