import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Camera, CameraOff, MapPin, RotateCcw, Send, X } from 'lucide-react';
import { toast } from 'sonner';
import type {
  AttendanceLocation,
  AttendanceReceipt,
  AuthResponse,
} from '@dexa/contracts';
import { api, ApiError, meKey } from '../../../lib/api';
import { errorMessage } from '../../../lib/errors';
import { useModal } from '../../../lib/useModal';
import { Button } from '../../../components/ui/button';
import { FormError } from '../../../components/shared/FormError';
import {
  AttendanceStamp,
  stampLines,
} from '../../../components/shared/AttendanceStamp';
import { wibTime } from '../wib';
import { type CameraError, useCamera } from './useCamera';
import { useCaptureLocation } from './useCaptureLocation';

const guidance: Record<CameraError, string> = {
  permission:
    'Akses kamera ditolak. Izinkan kamera untuk situs ini di pengaturan browser, lalu coba lagi.',
  missing: 'Kamera tidak ditemukan. Pastikan perangkat Anda memiliki kamera.',
  busy: 'Kamera sedang dipakai aplikasi lain. Tutup aplikasi tersebut, lalu coba lagi.',
  insecure:
    'Kamera hanya bisa dipakai melalui koneksi aman (HTTPS). Buka aplikasi lewat alamat HTTPS.',
  unknown: 'Kamera tidak dapat dibuka.',
};

type Shot = {
  blob: Blob;
  url: string;
  key: string;
  location: AttendanceLocation | null;
  takenAt: Date;
};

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
  const locator = useCaptureLocation();
  const { request } = locator;
  const queryClient = useQueryClient();
  const session = queryClient.getQueryData<AuthResponse | null>(meKey);
  // Lives only in memory; never written to browser storage.
  const [shot, setShot] = useState<Shot | null>(null);
  const [captureFailed, setCaptureFailed] = useState(false);
  const submit = useMutation({
    mutationFn: ({
      blob,
      key,
      location,
    }: Shot & { location: AttendanceLocation }) => {
      const body = new FormData();
      body.append('photo', blob, 'absen.jpg');
      body.append('location', JSON.stringify(location));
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
          'NOT_YET_JOINED',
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
    request();
  }, [start, request]);
  useEffect(
    () => () => {
      if (shot) URL.revokeObjectURL(shot.url);
    },
    [shot],
  );

  async function capture() {
    setCaptureFailed(false);
    // Frozen at the shutter: a location that arrives later never changes this shot.
    const location = locator.freeze();
    const takenAt = new Date();
    try {
      const blob = await camera.capture();
      // One key per capture: retries resend these exact bytes and location, a retake starts a new submission.
      setShot({
        blob,
        url: URL.createObjectURL(blob),
        key: crypto.randomUUID(),
        location,
        takenAt,
      });
      if (!location && locator.status === 'ready') request();
    } catch {
      setCaptureFailed(true);
      request();
    }
  }
  function retake() {
    submit.reset();
    setShot(null);
    void start();
    request();
  }
  const lines =
    shot &&
    stampLines({
      type: action === 'check-in' ? 'CHECK_IN' : 'CHECK_OUT',
      identity: session,
      at: shot.takenAt,
      location: shot.location,
    });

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
          {shot && lines ? (
            <>
              <img
                src={shot.url}
                alt="Foto yang akan dikirim"
                className="max-h-full w-full object-contain"
              />
              <AttendanceStamp
                lines={lines}
                note="Pratinjau · waktu perangkat"
              />
              <p className="sr-only">
                Pratinjau, waktu perangkat. {lines.join('. ')}
              </p>
            </>
          ) : (
            !camera.error && (
              <p
                role="status"
                className="absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-zinc-950/70 px-2.5 py-1 text-xs font-medium text-white tabular-nums"
              >
                <MapPin size={13} aria-hidden="true" />
                {locator.status === 'ready'
                  ? `Lokasi ±${Math.round(locator.accuracyM!)} m`
                  : locator.status === 'locating'
                    ? 'Mencari lokasi…'
                    : 'Lokasi tidak tersedia'}
              </p>
            )
          )}
        </div>
        {locator.status === 'unavailable' && (
          <div className="space-y-2" role="alert">
            <FormError
              message={
                locator.permissionDenied
                  ? 'Akses lokasi ditolak. Izinkan lokasi di pengaturan browser untuk absen.'
                  : 'Lokasi belum tersedia.'
              }
            />
            <Button
              variant="secondary"
              disabled={submit.isPending}
              onClick={request}
            >
              Coba lagi
            </Button>
          </div>
        )}
        {shot && !shot.location && (
          <p className="text-sm text-secondary">
            Ambil ulang foto setelah lokasi tersedia untuk mengirim absensi.
          </p>
        )}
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
                disabled={submit.isPending || !shot.location}
                onClick={() => {
                  if (shot.location)
                    submit.mutate({ ...shot, location: shot.location });
                }}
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
              // Location is required, so a shot without a fix could never be sent.
              disabled={!camera.ready || locator.status !== 'ready'}
              onClick={() => void capture()}
            >
              <Camera size={18} aria-hidden="true" />
              Ambil foto
            </Button>
            <p className="text-center text-xs text-muted">
              Lokasi perangkat wajib untuk absen; dapat dilihat Anda dan HR.
            </p>
          </div>
        )}
      </div>
    </dialog>
  );
}
