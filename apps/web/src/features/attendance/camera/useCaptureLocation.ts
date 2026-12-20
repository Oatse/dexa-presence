import { useCallback, useEffect, useRef, useState } from 'react';
import type { AttendanceLocation } from '@dexa/contracts';

type LocationStatus = 'locating' | 'ready' | 'unavailable';

const MAX_AGE_MS = 30_000;

/** Device location frozen with each capture. */
export function useCaptureLocation() {
  const attempt = useRef(0);
  const watch = useRef<number | null>(null);
  const fix = useRef<AttendanceLocation | null>(null);
  const [status, setStatus] = useState<LocationStatus>('locating');
  const [accuracyM, setAccuracyM] = useState<number>();
  const [permissionDenied, setPermissionDenied] = useState(false);

  const request = useCallback(() => {
    if (watch.current !== null)
      navigator.geolocation?.clearWatch(watch.current);
    watch.current = null;
    const current = ++attempt.current;
    fix.current = null;
    setStatus('locating');
    setPermissionDenied(false);
    if (!navigator.geolocation) {
      setStatus('unavailable');
      return;
    }
    watch.current = navigator.geolocation.watchPosition(
      ({ coords, timestamp }) => {
        if (current !== attempt.current) return;
        // The API rejects accuracy past 1000 km; such a fix is useless anyway.
        if (!(coords.accuracy <= 1_000_000)) {
          setStatus('unavailable');
          return;
        }
        const altitude = coords.altitude;
        fix.current = {
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracyM: coords.accuracy,
          altitudeM:
            altitude !== null && altitude >= -12_000 && altitude <= 100_000
              ? altitude
              : null,
          deviceCapturedAt: new Date(timestamp).toISOString(),
        };
        setAccuracyM(coords.accuracy);
        setStatus('ready');
      },
      (error) => {
        if (
          current === attempt.current &&
          (error.code === 1 || fix.current === null)
        ) {
          fix.current = null;
          setPermissionDenied(error.code === 1);
          setStatus('unavailable');
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 5000 },
    );
  }, []);

  /** Snapshot for a shot: the current fix if at most 30 s old, else null. Later callbacks are ignored. */
  const freeze = useCallback(() => {
    attempt.current++;
    if (watch.current !== null)
      navigator.geolocation?.clearWatch(watch.current);
    watch.current = null;
    const location = fix.current;
    return location &&
      Date.now() - Date.parse(location.deviceCapturedAt!) <= MAX_AGE_MS
      ? location
      : null;
  }, []);

  useEffect(
    () => () => {
      attempt.current++;
      if (watch.current !== null)
        navigator.geolocation?.clearWatch(watch.current);
    },
    [],
  );

  return { status, accuracyM, permissionDenied, request, freeze };
}
