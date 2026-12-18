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
      className="space-y-4 rounded-xl border border-border bg-surface p-6"
    >
      <p>{errorMessage(error)}</p>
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
