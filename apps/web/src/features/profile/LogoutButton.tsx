import { useState } from 'react';
import { useNavigate } from 'react-router';
import { LogOut } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError, meKey, queryClient } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { Button } from '../../components/ui/button';

export function LogoutButton({
  className,
  variant = 'secondary',
}: {
  className?: string;
  variant?: 'secondary' | 'ghost';
}) {
  const [pending, setPending] = useState(false);
  const navigate = useNavigate();
  async function logout() {
    setPending(true);
    try {
      await api<void>('/auth/logout', { method: 'POST' });
    } catch (error) {
      // The HttpOnly cookie stays valid until the server confirms, so never claim a logout that did not happen.
      if (!(error instanceof ApiError && error.code === 'UNAUTHENTICATED')) {
        toast.error(`Gagal keluar. ${errorMessage(error)}`);
        setPending(false);
        return;
      }
    }
    await queryClient.cancelQueries();
    queryClient.clear();
    queryClient.setQueryData(meKey, null);
    toast.success('Anda telah keluar.');
    void navigate('/masuk', { replace: true });
  }
  return (
    <Button
      variant={variant}
      className={className}
      disabled={pending}
      onClick={() => void logout()}
    >
      <LogOut size={18} aria-hidden="true" />
      {pending ? 'Sedang keluar…' : 'Keluar'}
    </Button>
  );
}
