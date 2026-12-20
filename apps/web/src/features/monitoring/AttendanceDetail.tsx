import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AttendanceLocation } from '@dexa/contracts';
import { attendanceDetailQuery } from '../../lib/api';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { ErrorState } from '../../components/shared/ErrorState';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { EvidenceButtons } from '../../components/shared/EvidenceButtons';
import { EvidenceViewer } from '../../components/shared/EvidenceViewer';
import { formatLocation } from '../../components/shared/AttendanceStamp';
import {
  LocationMap,
  type MapPoint,
} from '../../components/shared/LocationMap';
import { EmployeeDialog } from '../employees/EmployeeDialog';
import {
  attendanceDuration,
  wibTimeLabel,
  wibWorkDate,
} from '../attendance/wib';

export function AttendanceDetail({
  attendanceId,
  onClose,
}: {
  attendanceId: string;
  onClose: () => void;
}) {
  const [photo, setPhoto] = useState<'CHECK_IN' | 'CHECK_OUT'>();
  const record = useQuery(attendanceDetailQuery(attendanceId));
  const events: {
    label: MapPoint['label'];
    location: AttendanceLocation | null;
  }[] = record.data
    ? [
        { label: 'Masuk', location: record.data.checkInLocation },
        ...(record.data.checkOutAt
          ? [
              {
                label: 'Pulang' as const,
                location: record.data.checkOutLocation,
              },
            ]
          : []),
      ]
    : [];
  const points = events.flatMap(({ label, location }) =>
    location ? [{ label, location }] : [],
  );
  return (
    <EmployeeDialog title="Detail absensi" onClose={onClose}>
      {record.isPending ? (
        <Skeleton />
      ) : record.isError ? (
        <ErrorState
          attendance
          error={record.error}
          retry={() => void record.refetch()}
        />
      ) : (
        <div className="space-y-4">
          <div>
            <p className="font-semibold">{record.data.employee.fullName}</p>
            <p className="text-sm text-secondary">
              {record.data.employee.nik} · {record.data.employee.department}
            </p>
            {record.data.employee.status === 'INACTIVE' && (
              <p className="text-xs text-muted">Nonaktif</p>
            )}
          </div>
          <p className="text-sm">{wibWorkDate(record.data.workDate)}</p>
          <StatusBadge status={record.data.status} />
          <dl className="grid grid-cols-3 gap-3 text-sm">
            {[
              ['Masuk', wibTimeLabel(record.data.checkInAt)],
              ['Pulang', wibTimeLabel(record.data.checkOutAt)],
              ['Durasi', attendanceDuration(record.data.durationSeconds)],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-secondary">{label}</dt>
                <dd className="mt-1 tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <EvidenceButtons
            evidence={record.data.evidence}
            expired={record.data.expiredEvidence}
            onSelect={setPhoto}
          />
          <section
            aria-labelledby="detail-location"
            className="space-y-3 border-t border-divider pt-4"
          >
            <div className="flex items-baseline justify-between gap-3">
              <h3 id="detail-location" className="text-sm font-semibold">
                Lokasi
              </h3>
              {points.length > 0 && (
                <span className="text-xs text-muted">Dilaporkan perangkat</span>
              )}
            </div>
            <dl className="space-y-2 text-sm">
              {events.map(({ label, location }) => (
                <div key={label} className="flex gap-3">
                  <dt className="w-14 shrink-0 text-secondary">{label}</dt>
                  <dd className="min-w-0 tabular-nums break-words">
                    {location
                      ? formatLocation(location)
                      : 'Lokasi tidak tersedia'}
                  </dd>
                </div>
              ))}
            </dl>
            {points.length > 0 && <LocationMap points={points} />}
          </section>
          {photo && (
            <EvidenceViewer
              attendanceId={attendanceId}
              type={photo}
              title={photo === 'CHECK_IN' ? 'Foto masuk' : 'Foto pulang'}
              onClose={() => setPhoto(undefined)}
            />
          )}
        </div>
      )}
      <div className="mt-5 flex justify-end">
        <Button variant="secondary" onClick={onClose}>
          Tutup detail
        </Button>
      </div>
    </EmployeeDialog>
  );
}
