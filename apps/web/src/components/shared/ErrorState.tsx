import { CircleAlert } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { Button } from '../ui/button';
import { Card } from '../ui/card';

export function ErrorState({
  error,
  retry,
  attendance = false,
}: {
  attendance?: boolean;
  error: unknown;
  retry: () => void;
}) {
  const unavailable =
    attendance &&
    error instanceof ApiError &&
    (error.status === 503 || error.status === 504);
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
      <h2 className="text-base font-semibold">
        {unavailable
          ? 'Data absensi sedang tidak tersedia'
          : 'Gagal memuat data'}
      </h2>
      <p className="text-sm text-secondary">
        {unavailable
          ? 'Data absensi belum dapat dimuat saat ini. Silakan coba lagi.'
          : errorMessage(error)}
      </p>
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
