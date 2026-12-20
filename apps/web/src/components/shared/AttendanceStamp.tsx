import type { AttendanceLocation } from '@dexa/contracts';
import { wibStampTime } from '../../features/attendance/wib';

/** Lat -6.255011 Long 106.799087 ±12 m Alt 55 m */
export const formatLocation = (location: AttendanceLocation) =>
  `Lat ${location.latitude.toFixed(6)} Long ${location.longitude.toFixed(6)} ±${Math.round(location.accuracyM)} m${location.altitudeM === null ? '' : ` Alt ${Math.round(location.altitudeM)} m`}`;

export function stampLines({
  type,
  identity,
  at,
  location,
}: {
  type: 'CHECK_IN' | 'CHECK_OUT';
  identity?: { fullName: string; nik: string } | null;
  at: Date | string;
  location: AttendanceLocation | null;
}) {
  const action = type === 'CHECK_IN' ? 'ABSEN MASUK' : 'ABSEN PULANG';
  return [
    identity ? `${action} | ${identity.fullName} (${identity.nik})` : action,
    wibStampTime(at),
    location ? formatLocation(location) : 'Lokasi tidak tersedia',
  ];
}

/** Visual overlay only; callers render the same lines as text for screen readers. */
export function AttendanceStamp({
  lines,
  note,
}: {
  lines: string[];
  note?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className="absolute inset-x-0 bottom-0 bg-zinc-950/70 px-3 py-2 text-[11px] leading-snug break-words text-white tabular-nums sm:text-xs"
    >
      {note && (
        <p className="mb-0.5 text-[10px] font-medium text-white/80">{note}</p>
      )}
      {lines.map((line, index) => (
        <p key={index} className={index === 0 ? 'font-semibold' : undefined}>
          {line}
        </p>
      ))}
    </div>
  );
}
