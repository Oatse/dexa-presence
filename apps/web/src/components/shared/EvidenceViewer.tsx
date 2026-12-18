import { useEffect, useRef, useState } from 'react';
import { ApiError, apiBlob } from '../../lib/api';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { errorMessage } from '../../lib/errors';

export function EvidenceViewer({
  attendanceId,
  type,
  title,
  caption,
  onClose,
}: {
  attendanceId: string;
  type: 'CHECK_IN' | 'CHECK_OUT';
  title: string;
  caption: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    setUrl(undefined);
    setError(undefined);
    const controller = new AbortController();
    let objectUrl: string | undefined;
    void apiBlob(
      `/attendances/${attendanceId}/evidences/${type === 'CHECK_IN' ? 'check-in' : 'check-out'}`,
      controller.signal,
    )
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attendanceId, type, attempt]);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="evidence-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-auto w-full max-w-lg rounded-xl bg-surface p-5 backdrop:bg-black/60"
    >
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 id="evidence-title" className="text-lg font-semibold">
          {title}
        </h2>
        <Button variant="secondary" onClick={onClose}>
          Tutup foto
        </Button>
      </div>
      <figure>
        {error ? (
          <div role="alert">
            <p>
              {error instanceof ApiError && error.status === 404
                ? 'Foto tidak tersedia. Foto mungkin sudah kedaluwarsa atau dihapus.'
                : errorMessage(error)}
            </p>
            {!(error instanceof ApiError && error.status === 404) && (
              <Button
                variant="secondary"
                onClick={() => setAttempt((value) => value + 1)}
              >
                Coba lagi
              </Button>
            )}
          </div>
        ) : url ? (
          <img
            src={url}
            alt={title}
            onError={() => setError(new Error('Image unavailable'))}
            className="max-h-[70dvh] w-full rounded-lg object-contain"
          />
        ) : (
          <Skeleton />
        )}
        <figcaption className="mt-4 text-sm">{caption}</figcaption>
      </figure>
    </dialog>
  );
}
