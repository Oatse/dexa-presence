import { useCallback, useEffect, useRef, useState } from 'react';

export type CameraError =
  'insecure' | 'permission' | 'missing' | 'busy' | 'unknown';

const MAX_EDGE = 1280;

function cameraError(error: unknown): CameraError {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'permission';
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return 'missing';
  if (name === 'NotReadableError' || name === 'AbortError') return 'busy';
  return 'unknown';
}

/** Owns the camera stream: every exit path (capture, stop, unmount) releases all tracks. */
export function useCamera() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  // Bumped by stop() so a getUserMedia call that resolves late releases its own stream.
  const attempt = useRef(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<CameraError | null>(null);

  const stop = useCallback(() => {
    attempt.current++;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setReady(false);
  }, []);

  const start = useCallback(async () => {
    stop();
    const current = attempt.current;
    setError(null);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError('insecure');
      return;
    }
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user' },
        audio: false,
      });
      if (current !== attempt.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      const video = videoRef.current;
      if (!video) return;
      // Capture needs real frame dimensions, which arrive after the stream is attached.
      video.addEventListener(
        'loadeddata',
        () => setReady(current === attempt.current),
        { once: true },
      );
      video.srcObject = media;
    } catch (reason) {
      if (current === attempt.current) setError(cameraError(reason));
    }
  }, [stop]);

  /** Draws the current frame unmirrored, then releases the camera. */
  const capture = useCallback(async () => {
    const video = videoRef.current;
    if (!video?.videoWidth) throw new Error('Camera frame unavailable');
    const scale = Math.min(
      1,
      MAX_EDGE / Math.max(video.videoWidth, video.videoHeight),
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas
      .getContext('2d')
      ?.drawImage(video, 0, 0, canvas.width, canvas.height);
    stop();
    return new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Capture failed'))),
        'image/jpeg',
        0.8,
      ),
    );
  }, [stop]);

  useEffect(() => stop, [stop]);

  return { videoRef, ready, error, start, capture };
}
