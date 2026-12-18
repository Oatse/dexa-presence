import { useEffect, useRef, useState } from 'react';
import type { MonitoringTodayRow } from '@dexa/contracts';
import { apiBlob } from '../../lib/api';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { wibTime } from '../attendance/wib';

export function EvidenceViewer({
  row,
  onClose,
}: {
  row: MonitoringTodayRow;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    const controller = new AbortController();
    let objectUrl: string | undefined;
    void apiBlob(
      `/attendances/${row.attendanceId}/evidences/check-in`,
      controller.signal,
    )
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [row.attendanceId]);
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
          Foto absensi
        </h2>
        <Button variant="secondary" onClick={onClose}>
          Tutup foto
        </Button>
      </div>
      <figure>
        {failed ? (
          <p role="alert">Foto tidak tersedia.</p>
        ) : url ? (
          <img
            src={url}
            alt={`Foto absen masuk ${row.fullName}`}
            onError={() => setFailed(true)}
            className="max-h-[70dvh] w-full rounded-lg object-contain"
          />
        ) : (
          <Skeleton />
        )}
        <figcaption className="mt-4 text-sm">
          {row.fullName} · Masuk {row.checkInAt ? wibTime(row.checkInAt) : '—'}{' '}
          WIB
        </figcaption>
      </figure>
    </dialog>
  );
}
