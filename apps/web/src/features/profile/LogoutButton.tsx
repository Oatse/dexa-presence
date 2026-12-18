import { useState } from 'react';
import { useNavigate } from 'react-router';
import { LogOut } from 'lucide-react';
import { toast } from 'sonner';
import { api, meKey, queryClient } from '../../lib/api';
import { Button } from '../../components/ui/button';

export function LogoutButton() {
  const [pending, setPending] = useState(false);
  const navigate = useNavigate();
  async function logout() {
    setPending(true);
    try {
      await api<void>('/auth/logout', { method: 'POST' });
    } catch {
      /* Local access ends even when the server cannot be reached. */
    } finally {
      await queryClient.cancelQueries();
      queryClient.clear();
      // Prevent a failed logout from immediately restoring the cookie session.
      queryClient.setQueryData(meKey, null);
      toast.success('Anda telah keluar.');
      void navigate('/masuk', { replace: true });
      setPending(false);
    }
  }
  return (
    <Button
      variant="secondary"
      disabled={pending}
      onClick={() => void logout()}
    >
      <LogOut size={18} />
      {pending ? 'Sedang keluar…' : 'Keluar'}
    </Button>
  );
}
