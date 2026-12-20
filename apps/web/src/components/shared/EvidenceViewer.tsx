import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ImageOff, X } from 'lucide-react';
import { ApiError, apiBlob, attendanceDetailQuery } from '../../lib/api';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { errorMessage } from '../../lib/errors';
import { useModal } from '../../lib/useModal';
import { AttendanceStamp, stampLines } from './AttendanceStamp';
import { LocationMap } from './LocationMap';

export function EvidenceViewer({
  attendanceId,
  type,
  title,
  onClose,
}: {
  attendanceId: string;
  type: 'CHECK_IN' | 'CHECK_OUT';
  title: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  // Metadata loads and fails apart from the photo, so a failed fetch never reads as "no location".
  const detail = useQuery({
    ...attendanceDetailQuery(attendanceId),
    staleTime: 0,
  });
  const location =
    detail.data?.[type === 'CHECK_IN' ? 'checkInLocation' : 'checkOutLocation'];
  const at = detail.data?.[type === 'CHECK_IN' ? 'checkInAt' : 'checkOutAt'];
  const lines =
    detail.data && at
      ? stampLines({
          type,
          identity: detail.data.employee,
          at,
          location: location ?? null,
        })
      : undefined;
  useModal(dialog);
  useEffect(() => {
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
        event.stopPropagation();
        onClose();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl bg-surface p-0 shadow-sm backdrop:bg-zinc-950/60"
    >
      <div className="flex items-center justify-between gap-4 border-b border-divider py-3 pr-3 pl-5">
        <h2 id="evidence-title" className="text-base font-semibold">
          {title}
        </h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Tutup foto"
          onClick={onClose}
        >
          <X size={18} aria-hidden="true" />
        </Button>
      </div>
      <figure className="m-0 p-5">
        {error ? (
          <div
            role="alert"
            className="flex flex-col items-center gap-3 rounded-xl bg-subtle px-6 py-10 text-center text-sm text-secondary"
          >
            <ImageOff size={22} aria-hidden="true" />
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
          <div className="relative overflow-hidden rounded-xl bg-zinc-950">
            <img
              src={url}
              alt={title}
              onError={() => setError(new Error('Image unavailable'))}
              className="max-h-[65dvh] w-full object-contain"
            />
            {lines && (
              <AttendanceStamp
                lines={lines}
                note={location ? 'Lokasi dilaporkan perangkat' : undefined}
              />
            )}
          </div>
        ) : (
          <Skeleton />
        )}
        <figcaption className="mt-4 space-y-3 text-sm text-secondary">
          {lines ? (
            <>
              <span className="sr-only">{lines.join('. ')}</span>
              {location && (
                <LocationMap
                  points={[
                    {
                      label: type === 'CHECK_IN' ? 'Masuk' : 'Pulang',
                      location,
                    },
                  ]}
                />
              )}
            </>
          ) : detail.isError ? (
            <div role="alert" className="flex flex-wrap items-center gap-3">
              <p>Keterangan absensi tidak dapat dimuat.</p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void detail.refetch()}
              >
                Muat ulang keterangan
              </Button>
            </div>
          ) : (
            <p role="status">Memuat keterangan…</p>
          )}
        </figcaption>
      </figure>
    </dialog>
  );
}
