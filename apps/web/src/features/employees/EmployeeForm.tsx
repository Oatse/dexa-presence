import type {
  Department,
  Employee,
  EmployeeCreated,
  EmployeeInput,
} from '@dexa/contracts';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { api, ApiError } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { FormError } from '../../components/shared/FormError';
import { EmployeeDialog, selectClass } from './EmployeeDialog';

const text = z
  .string()
  .trim()
  .min(1, 'Wajib diisi.')
  .max(191, 'Maksimal 191 karakter.');
const schema = z.object({
  fullName: text,
  workEmail: text.pipe(z.email('Email tidak valid.')),
  departmentId: z.uuid('Pilih departemen.'),
  jobTitle: text,
  joinDate: z.iso.date('Tanggal tidak valid.'),
});

export function EmployeeForm({
  employee,
  departments,
  onClose,
  onSaved,
}: {
  employee?: Employee;
  departments: Department[];
  onClose: () => void;
  onSaved: (created?: EmployeeCreated) => void;
}) {
  const initial: EmployeeInput = {
    fullName: employee?.fullName ?? '',
    workEmail: employee?.workEmail ?? '',
    departmentId: employee?.department.id ?? '',
    jobTitle: employee?.jobTitle ?? '',
    joinDate: employee?.joinDate.slice(0, 10) ?? '',
  };
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<EmployeeInput>({
    resolver: zodResolver(schema),
    defaultValues: initial,
  });
  const submit = handleSubmit(async (values) => {
    try {
      if (employee) {
        const body: Partial<EmployeeInput> = {};
        for (const key of Object.keys(values) as (keyof EmployeeInput)[]) {
          if (values[key] !== initial[key]) body[key] = values[key];
        }
        if (Object.keys(body).length)
          await api<Employee>(`/employees/${employee.id}`, {
            method: 'PATCH',
            body,
          });
        toast.success('Data karyawan berhasil disimpan.');
        onSaved();
      } else {
        const created = await api<EmployeeCreated>('/employees', {
          method: 'POST',
          body: values,
        });
        toast.success('Karyawan berhasil ditambahkan.');
        onSaved(created);
      }
    } catch (error) {
      setError(
        error instanceof ApiError && error.code === 'EMAIL_TAKEN'
          ? 'workEmail'
          : 'root',
        { message: errorMessage(error) },
        { shouldFocus: true },
      );
    }
  });
  return (
    <EmployeeDialog
      title={employee ? 'Ubah karyawan' : 'Tambah karyawan'}
      pending={isSubmitting}
      onClose={onClose}
    >
      <form
        className="space-y-4"
        noValidate
        onSubmit={(event) => void submit(event)}
      >
        <fieldset disabled={isSubmitting} className="space-y-4">
          {(
            [
              'fullName',
              'workEmail',
              'departmentId',
              'jobTitle',
              'joinDate',
            ] as const
          ).map((name) => {
            const label = {
              fullName: 'Nama lengkap',
              workEmail: 'Email kerja',
              departmentId: 'Departemen',
              jobTitle: 'Jabatan',
              joinDate: 'Tanggal bergabung',
            }[name];
            return (
              <div key={name}>
                <Label htmlFor={`employee-${name}`}>{label}</Label>
                {name === 'departmentId' ? (
                  <select
                    id={`employee-${name}`}
                    className={selectClass}
                    {...register(name)}
                    aria-invalid={!!errors[name]}
                    aria-describedby={
                      errors[name] ? `${name}-error` : undefined
                    }
                  >
                    <option value="">Pilih departemen</option>
                    {departments.map((department) => (
                      <option key={department.id} value={department.id}>
                        {department.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    id={`employee-${name}`}
                    type={
                      name === 'joinDate'
                        ? 'date'
                        : name === 'workEmail'
                          ? 'email'
                          : 'text'
                    }
                    autoComplete={
                      name === 'workEmail'
                        ? 'email'
                        : name === 'fullName'
                          ? 'name'
                          : 'off'
                    }
                    {...register(name)}
                    aria-invalid={!!errors[name]}
                    aria-describedby={
                      errors[name] ? `${name}-error` : undefined
                    }
                  />
                )}
                {errors[name] && (
                  <p
                    id={`${name}-error`}
                    role="alert"
                    className="mt-1 text-sm text-warning-strong"
                  >
                    {errors[name].message}
                  </p>
                )}
              </div>
            );
          })}
        </fieldset>
        <FormError message={errors.root?.message} />
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={isSubmitting}
            onClick={onClose}
          >
            Batal
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Menyimpan…' : 'Simpan'}
          </Button>
        </div>
      </form>
    </EmployeeDialog>
  );
}
