import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AttendanceRecord } from '@dexa/contracts';
import { api } from '../../lib/api';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { ErrorState } from '../../components/shared/ErrorState';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { EvidenceButtons } from '../../components/shared/EvidenceButtons';
import { EvidenceViewer } from '../../components/shared/EvidenceViewer';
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
  const record = useQuery({
    queryKey: ['monitoring', 'detail', attendanceId],
    queryFn: ({ signal }) =>
      api<AttendanceRecord>(`/attendances/${attendanceId}`, { signal }),
  });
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
            onSelect={setPhoto}
          />
          {photo && (
            <EvidenceViewer
              attendanceId={attendanceId}
              type={photo}
              title={photo === 'CHECK_IN' ? 'Foto masuk' : 'Foto pulang'}
              caption={`${record.data.employee.fullName} · ${wibWorkDate(record.data.workDate)} · ${wibTimeLabel(photo === 'CHECK_IN' ? record.data.checkInAt : record.data.checkOutAt)}`}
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
