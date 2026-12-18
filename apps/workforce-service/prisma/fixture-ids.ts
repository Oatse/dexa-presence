export const HR_DEPARTMENT_ID = '00000000-0000-4000-8000-000000000001';
export const HR_EMPLOYEE_ID = '00000000-0000-4000-8000-000000000002';
export const HR_ACCOUNT_ID = '00000000-0000-4000-8000-000000000003';
export const EMPLOYEE_ID = '00000000-0000-4000-8000-000000000004';
export const EMPLOYEE_ACCOUNT_ID = '00000000-0000-4000-8000-000000000005';

// Shared with the Attendance development seed; never includes HR or Budi.
export const INACTIVE_DAYS_AGO = 15;
export const MONITORING_EMPLOYEE_IDS = Array.from(
  { length: 29 },
  (_, index) =>
    `20000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
);
export const MONITORING_DEPARTMENT_IDS = [
  HR_DEPARTMENT_ID,
  ...Array.from(
    { length: 7 },
    (_, index) =>
      `21000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  ),
];
