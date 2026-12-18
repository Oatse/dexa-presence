import { CircleAlert } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { Button } from '../ui/button';

export function ErrorState({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <section
      role="alert"
      className="flex w-full max-w-md flex-col items-center gap-4 rounded-xl border border-border bg-surface p-8 text-center"
    >
      <CircleAlert size={32} aria-hidden="true" className="text-secondary" />
      <h2 className="text-lg font-semibold">Gagal memuat data</h2>
      <p className="text-secondary">{errorMessage(error)}</p>
      <Button variant="secondary" onClick={retry}>
        Coba lagi
      </Button>
      {error instanceof ApiError && (
        <p className="text-xs text-secondary">
          Kode referensi: {error.requestId}
        </p>
      )}
    </section>
  );
}
