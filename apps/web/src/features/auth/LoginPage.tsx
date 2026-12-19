import type { AuthResponse } from '@dexa/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { UserRound } from 'lucide-react';
import { z } from 'zod';
import { api, meKey, queryClient } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { PasswordField } from '../../components/shared/PasswordField';
import { Wordmark } from '../../components/shared/Wordmark';
import { FormError } from '../../components/shared/FormError';
import { ContourBackground } from './ContourBackground';
import { Card } from '../../components/ui/card';

const schema = z.object({
  identifier: z.string().trim().min(1, 'Masukkan NIK atau email.'),
  password: z.string().min(1, 'Masukkan kata sandi.'),
});
export function LoginPage() {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  const submit = handleSubmit(async (values) => {
    try {
      const session = await api<AuthResponse>('/auth/login', {
        method: 'POST',
        body: values,
      });
      queryClient.setQueryData(meKey, session);
    } catch (error) {
      setError('root', { message: errorMessage(error) });
    }
  });
  return (
    <main className="relative isolate flex min-h-dvh items-center justify-center px-5 py-12">
      <ContourBackground />
      <Card className="w-full max-w-sm p-6 sm:p-8">
        <Wordmark />
        <h1 className="mt-8">Selamat datang</h1>
        <p className="mt-1.5 text-sm text-secondary">
          Masuk untuk mengakses ruang kerja Anda.
        </p>
        <form
          className="mt-6 space-y-4"
          onSubmit={(event) => void submit(event)}
          noValidate
        >
          <div>
            <Label htmlFor="identifier">NIK atau email</Label>
            <Input
              id="identifier"
              autoComplete="username"
              icon={<UserRound size={18} />}
              aria-invalid={!!errors.identifier}
              aria-describedby={
                errors.identifier ? 'identifier-error' : undefined
              }
              {...register('identifier')}
            />
            {errors.identifier && (
              <p
                id="identifier-error"
                className="mt-1.5 text-sm text-warning-strong"
              >
                {errors.identifier.message}
              </p>
            )}
          </div>
          <PasswordField
            id="password"
            label="Kata sandi"
            autoComplete="current-password"
            registration={register('password')}
            error={errors.password?.message}
          />
          <FormError message={errors.root?.message} />
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? 'Sedang masuk…' : 'Masuk'}
          </Button>
        </form>
      </Card>
    </main>
  );
}
