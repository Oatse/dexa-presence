import { useState, type ComponentType } from 'react';
import { ExternalLink, Map as MapIcon } from 'lucide-react';
import type { AttendanceLocation } from '@dexa/contracts';
import { Button } from '../ui/button';

export type MapPoint = {
  label: 'Masuk' | 'Pulang';
  location: AttendanceLocation;
};
type MapView = ComponentType<{ points: MapPoint[]; onError: () => void }>;

export const osmUrl = ({ latitude, longitude }: AttendanceLocation) =>
  `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`;

/** Text links always work; the Leaflet map and its tiles load only after the user asks. */
export function LocationMap({ points }: { points: MapPoint[] }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [View, setView] = useState<MapView>();

  function toggle() {
    setOpen(!open);
    if (open) return;
    setFailed(false);
    if (!View)
      import('./AttendanceLocationMap').then(
        (module) => setView(() => module.default),
        () => setFailed(true),
      );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          variant="secondary"
          size="sm"
          aria-expanded={open}
          onClick={toggle}
        >
          <MapIcon size={15} aria-hidden="true" />
          {open ? 'Tutup peta' : 'Lihat di peta'}
        </Button>
        {/* Two links stack on their own lines instead of wrapping mid-row. */}
        <div
          className={
            points.length > 1
              ? 'flex basis-full flex-col items-start gap-1.5'
              : 'contents'
          }
        >
          {points.map((point) => (
            <a
              key={point.label}
              href={osmUrl(point.location)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-sm text-secondary underline underline-offset-2 hover:text-text"
            >
              {points.length > 1
                ? `Buka lokasi ${point.label.toLowerCase()} di OpenStreetMap`
                : 'Buka di OpenStreetMap'}
              <span className="sr-only"> (tab baru)</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          ))}
        </div>
      </div>
      {open &&
        (failed ? (
          <p role="alert" className="text-sm text-secondary">
            Peta tidak dapat dimuat.
          </p>
        ) : (
          <>
            {View ? (
              <View points={points} onError={() => setFailed(true)} />
            ) : (
              <div
                role="status"
                className="h-56 animate-pulse rounded-xl bg-neutral-soft"
              >
                <span className="sr-only">Memuat peta…</span>
              </div>
            )}
            <p className="text-xs text-muted">
              Peta memakai OpenStreetMap; penyedia menerima alamat IP dan area
              peta yang dimuat.
            </p>
          </>
        ))}
    </div>
  );
}
