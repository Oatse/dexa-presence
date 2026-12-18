import { Users } from 'lucide-react';
import { PageHeader } from '../../components/shared/PageHeader';
import { EmptyState } from '../../components/shared/EmptyState';

export function EmployeesPage() {
  return (
    <>
      <PageHeader title="Data Karyawan" />
      <EmptyState
        icon={Users}
        message="Fitur data karyawan sedang dalam pengembangan."
      />
    </>
  );
}
