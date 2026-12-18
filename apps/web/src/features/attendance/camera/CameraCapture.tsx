import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Camera, CameraOff, RotateCcw, Send, X } from 'lucide-react';
import { toast } from 'sonner';
import type { AttendanceReceipt } from '@dexa/contracts';
import { api, ApiError } from '../../../lib/api';
import { errorMessage } from '../../../lib/errors';
import { useModal } from '../../../lib/useModal';
import { Button } from '../../../components/ui/button';
import { FormError } from '../../../components/shared/FormError';
import { wibTime } from '../wib';
import { type CameraError, useCamera } from './useCamera';

const guidance: Record<CameraError, string> = {
  permission:
    'Akses kamera ditolak. Izinkan kamera untuk situs ini di pengaturan browser, lalu coba lagi.',
  missing: 'Kamera tidak ditemukan. Pastikan perangkat Anda memiliki kamera.',
  busy: 'Kamera sedang dipakai aplikasi lain. Tutup aplikasi tersebut, lalu coba lagi.',
  insecure:
    'Kamera hanya bisa dipakai melalui koneksi aman (HTTPS). Buka aplikasi lewat alamat HTTPS.',
  unknown: 'Kamera tidak dapat dibuka.',
};

type Shot = { blob: Blob; url: string; key: string };

export function CameraCapture({
  action,
  onClose,
}: {
  action: 'check-in' | 'check-out';
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const camera = useCamera();
  const { start } = camera;
  const queryClient = useQueryClient();
  // Lives only in memory; never written to browser storage.
  const [shot, setShot] = useState<Shot | null>(null);
  const [captureFailed, setCaptureFailed] = useState(false);
  const submit = useMutation({
    mutationFn: ({ blob, key }: Shot) => {
      const body = new FormData();
      body.append('photo', blob, 'absen.jpg');
      return api<AttendanceReceipt>(`/attendances/${action}`, {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': key },
      });
    },
    onSuccess: (receipt) => {
      toast.success(
        `Absen ${action === 'check-in' ? 'masuk' : 'pulang'} tercatat pukul ${wibTime(receipt.occurredAt)} WIB.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['attendance'] });
      onClose();
    },
    onError: (error) => {
      // Another tab or a changed business date can make this capture ineligible.
      if (
        error instanceof ApiError &&
        [
          'ALREADY_CHECKED_IN',
          'ALREADY_CHECKED_OUT',
          'NOT_CHECKED_IN',
        ].includes(error.code)
      ) {
        toast.error(errorMessage(error));
        void queryClient.invalidateQueries({ queryKey: ['attendance'] });
        onClose();
      }
    },
  });

  useModal(dialog);
  useEffect(() => {
    void start();
  }, [start]);
  useEffect(
    () => () => {
      if (shot) URL.revokeObjectURL(shot.url);
    },
    [shot],
  );

  async function capture() {
    setCaptureFailed(false);
    try {
      const blob = await camera.capture();
      // One key per capture: retries resend these exact bytes, a retake starts a new submission.
      setShot({
        blob,
        url: URL.createObjectURL(blob),
        key: crypto.randomUUID(),
      });
    } catch {
      setCaptureFailed(true);
    }
  }
  function retake() {
    submit.reset();
    setShot(null);
    void start();
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="camera-title"
      onCancel={(event) => {
        event.preventDefault();
        // Closing mid-send would hide whether the record landed.
        if (!submit.isPending) onClose();
      }}
      className="m-0 h-dvh max-h-none w-full max-w-none bg-surface p-0 backdrop:bg-zinc-950/60 md:m-auto md:h-fit md:max-w-lg md:rounded-2xl md:shadow-sm"
    >
      <div className="flex h-full flex-col gap-4 p-5 pt-3">
        <div className="-mr-2 flex items-center justify-between">
          <h2 id="camera-title" className="text-base font-semibold">
            {shot
              ? 'Periksa foto'
              : action === 'check-in'
                ? 'Absen Masuk'
                : 'Absen Pulang'}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Tutup kamera"
            disabled={submit.isPending}
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </Button>
        </div>
        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-xl bg-zinc-950 md:aspect-[4/3] md:flex-none">
          {/* Mirrored for a natural selfie view; the captured image is not. */}
          <video
            ref={camera.videoRef}
            autoPlay
            muted
            playsInline
            aria-label="Pratinjau kamera"
            className={`max-h-full w-full object-contain ${shot ? 'hidden' : ''}`}
          />
          {shot && (
            <img
              src={shot.url}
              alt="Foto yang akan dikirim"
              className="max-h-full w-full object-contain"
            />
          )}
        </div>
        {camera.error ? (
          <div role="alert" className="space-y-3 text-sm">
            <FormError message={guidance[camera.error]} icon={CameraOff} />
            <p className="text-secondary">
              Jika masih gagal, gunakan perangkat lain atau hubungi HR.
            </p>
            <Button className="w-full" onClick={() => void start()}>
              Coba lagi
            </Button>
          </div>
        ) : shot ? (
          <div className="space-y-3">
            <FormError
              message={submit.error ? errorMessage(submit.error) : undefined}
            />
            <div className="grid grid-cols-2 gap-3">
              <Button
                variant="secondary"
                disabled={submit.isPending}
                onClick={retake}
              >
                <RotateCcw size={16} aria-hidden="true" />
                Ambil ulang
              </Button>
              <Button
                disabled={submit.isPending}
                onClick={() => submit.mutate(shot)}
              >
                <Send size={16} aria-hidden="true" />
                {submit.isPending
                  ? 'Mengirim…'
                  : submit.isError
                    ? 'Coba kirim lagi'
                    : 'Kirim'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <FormError
              message={
                captureFailed
                  ? 'Kamera belum siap. Coba ambil foto lagi.'
                  : undefined
              }
            />
            <Button
              className="w-full"
              disabled={!camera.ready}
              onClick={() => void capture()}
            >
              <Camera size={18} aria-hidden="true" />
              Ambil foto
            </Button>
          </div>
        )}
      </div>
    </dialog>
  );
}
