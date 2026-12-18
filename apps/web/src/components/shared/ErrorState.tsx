import { CircleAlert } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { Button } from '../ui/button';
import { Card } from '../ui/card';

export function ErrorState({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <Card
      role="alert"
      className="mx-auto flex w-full max-w-md flex-col items-center gap-3 p-8 text-center"
    >
      <CircleAlert
        size={24}
        aria-hidden="true"
        className="text-warning-strong"
      />
      <h2 className="text-base font-semibold">Gagal memuat data</h2>
      <p className="text-sm text-secondary">{errorMessage(error)}</p>
      <Button variant="secondary" className="mt-2" onClick={retry}>
        Coba lagi
      </Button>
      {error instanceof ApiError && (
        <p className="text-xs text-muted tabular-nums">
          Kode referensi: {error.requestId}
        </p>
      )}
    </Card>
  );
}
