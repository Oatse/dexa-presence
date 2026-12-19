import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { MapPoint } from './LocationMap';

// Status pill colours: Masuk matches "Sedang Bekerja", Pulang matches "Selesai".
const pointColor = { Masuk: '#0b5a85', Pulang: '#14653a' } as const;

/** Loaded on demand: Leaflet and its CSS are fetched only after "Lihat di peta". */
export default function AttendanceLocationMap({
  points,
  onError,
}: {
  points: MapPoint[];
  onError: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const failed = useRef(onError);
  failed.current = onError;

  useEffect(() => {
    const map = L.map(container.current!, { scrollWheelZoom: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
    })
      .on('tileerror', () => failed.current())
      .addTo(map);
    let bounds = L.latLngBounds([]);
    for (const { label, location } of points) {
      const center = L.latLng(location.latitude, location.longitude);
      const color = pointColor[label];
      bounds = bounds.extend(
        center.toBounds(Math.max(location.accuracyM * 2, 120)),
      );
      L.circle(center, {
        radius: location.accuracyM,
        color,
        weight: 1,
        fillOpacity: 0.12,
        interactive: false,
      }).addTo(map);
      L.circleMarker(center, {
        radius: 7,
        color: '#ffffff',
        weight: 2,
        fillColor: color,
        fillOpacity: 1,
      })
        .bindTooltip(label, {
          permanent: true,
          direction: 'top',
          offset: [0, -8],
        })
        .addTo(map);
    }
    // Padding keeps the permanent labels inside the frame.
    map.fitBounds(bounds, { maxZoom: 17, padding: [40, 40] });
    return () => {
      map.remove();
    };
    // Points are fixed for one viewer; rebuilding on a new array identity would refetch tiles.
  }, []);

  return (
    <div className="space-y-2">
      <div
        ref={container}
        role="region"
        aria-label="Peta lokasi absensi"
        className="h-56 w-full overflow-hidden rounded-xl border border-border"
      />
      {points.length > 1 && (
        <ul className="flex gap-4 text-xs text-secondary">
          {points.map(({ label }) => (
            <li key={label} className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2.5 rounded-full"
                style={{ background: pointColor[label] }}
              />
              {label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
