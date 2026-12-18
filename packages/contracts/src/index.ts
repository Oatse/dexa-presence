export interface AuthResponse {
  employeeId: string;
  nik: string;
  fullName: string;
  role: 'EMPLOYEE' | 'HR_ADMIN';
  mustChangePassword: boolean;
  csrfToken: string;
}

export type InternalResolveResult = AuthResponse;

export interface InternalLoginResult {
  token: string;
  actor: InternalResolveResult;
}

export type AttendanceStatus =
  'BELUM_ABSEN' | 'SEDANG_BEKERJA' | 'SELESAI' | 'BELUM_LENGKAP';

export interface AttendanceToday {
  workDate: string;
  status: AttendanceStatus;
  checkInAt: string | null;
  checkOutAt: string | null;
  durationSeconds: number | null;
}

export interface CheckInReceipt {
  attendanceId: string;
  type: 'CHECK_IN';
  occurredAt: string;
}
