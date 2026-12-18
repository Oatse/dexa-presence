import type { AuthResponse } from '@dexa/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { toast } from 'sonner';
import { api, meKey, queryClient } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { PasswordField } from '../../components/shared/PasswordField';
import { FormError } from '../../components/shared/FormError';
import { Button } from '../../components/ui/button';

const schema = z
  .object({
    currentPassword: z.string().min(1, 'Masukkan kata sandi saat ini.'),
    newPassword: z
      .string()
      .min(8, 'Gunakan minimal 8 karakter.')
      .max(128, 'Gunakan maksimal 128 karakter.'),
    confirmPassword: z.string(),
  })
  .refine((values) => values.newPassword !== values.currentPassword, {
    path: ['newPassword'],
    message: 'Kata sandi baru harus berbeda dari kata sandi lama.',
  })
  .refine((values) => values.newPassword === values.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Konfirmasi kata sandi tidak cocok.',
  });
export function ChangePasswordForm({ onSuccess }: { onSuccess?: () => void }) {
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  const submit = handleSubmit(async ({ currentPassword, newPassword }) => {
    try {
      const session = await api<AuthResponse>('/auth/password', {
        method: 'PATCH',
        body: { currentPassword, newPassword },
      });
      queryClient.setQueryData(meKey, session);
      reset();
      toast.success('Kata sandi berhasil diubah.');
      onSuccess?.();
    } catch (error) {
      setError('root', { message: errorMessage(error) });
    }
  });
  return (
    <form
      className="mt-6 max-w-md space-y-5"
      onSubmit={(event) => void submit(event)}
      noValidate
    >
      <PasswordField
        id="currentPassword"
        label="Kata sandi saat ini"
        autoComplete="current-password"
        registration={register('currentPassword')}
        error={errors.currentPassword?.message}
      />
      <PasswordField
        id="newPassword"
        label="Kata sandi baru"
        autoComplete="new-password"
        registration={register('newPassword')}
        error={errors.newPassword?.message}
      />
      <p className="text-sm text-secondary">
        Gunakan 8–128 karakter, berbeda dari kata sandi lama.
      </p>
      <PasswordField
        id="confirmPassword"
        label="Konfirmasi kata sandi baru"
        autoComplete="new-password"
        registration={register('confirmPassword')}
        error={errors.confirmPassword?.message}
      />
      <FormError message={errors.root?.message} />
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? 'Menyimpan…' : 'Ubah kata sandi'}
      </Button>
    </form>
  );
}
