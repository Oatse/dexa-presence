import { useState } from 'react';
import type { EmployeeCreated } from '@dexa/contracts';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { EmployeeDialog } from './EmployeeDialog';

export function CredentialsDialog({
  created,
  onClose,
}: {
  created: EmployeeCreated;
  onClose: () => void;
}) {
  const [copyError, setCopyError] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(created.temporaryPassword);
      setCopyError(false);
      toast.success('Kata sandi disalin.');
    } catch {
      setCopyError(true);
    }
  }
  // Escape is ignored (pending): the password cannot be shown again.
  return (
    <EmployeeDialog title="Kredensial karyawan" pending onClose={onClose}>
      <dl className="space-y-3 text-sm">
        {[
          ['Nama', created.employee.fullName],
          ['NIK', created.employee.nik],
          ['Email', created.employee.workEmail],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-secondary">{label}</dt>
            <dd className="break-words font-medium">{value}</dd>
          </div>
        ))}
        <div>
          <dt className="text-secondary">Kata sandi sementara</dt>
          <dd className="mt-1 flex flex-wrap items-center gap-3">
            <code
              tabIndex={0}
              className="select-all break-all rounded-lg bg-subtle p-3 font-mono"
              aria-label="Kata sandi sementara"
            >
              {created.temporaryPassword}
            </code>
            <Button variant="secondary" onClick={() => void copy()}>
              Salin
            </Button>
          </dd>
        </div>
      </dl>
      <p className="mt-4 text-sm text-secondary">
        Kata sandi hanya ditampilkan sekali dan wajib diganti saat masuk
        berikutnya.
      </p>
      <div aria-live="polite">
        {copyError && (
          <p className="mt-3 text-sm text-warning-strong">
            Tidak dapat menyalin otomatis. Pilih kata sandi lalu salin secara
            manual.
          </p>
        )}
      </div>
      <div className="mt-5 flex justify-end">
        <Button onClick={onClose}>Selesai</Button>
      </div>
    </EmployeeDialog>
  );
}
