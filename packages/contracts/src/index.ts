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

export type CheckOutReceipt = Omit<CheckInReceipt, 'type'> & {
  type: 'CHECK_OUT';
};
export type AttendanceReceipt = CheckInReceipt | CheckOutReceipt;

export interface Paginated<T> {
  data: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export interface EligibleEmployee {
  employeeId: string;
  nik: string;
  fullName: string;
  department: string;
}

export interface MonitoringTodayRow extends EligibleEmployee {
  attendanceId: string | null;
  status: AttendanceStatus;
  checkInAt: string | null;
  checkOutAt: string | null;
  durationSeconds: number | null;
  evidence: ('CHECK_IN' | 'CHECK_OUT')[];
}

export interface MonitoringTodayResponse extends Paginated<MonitoringTodayRow> {
  workDate: string;
}

export interface AttendanceTodayBatch {
  workDate: string;
  rows: Omit<MonitoringTodayRow, 'nik' | 'fullName' | 'department'>[];
}

export interface AttendanceHistoryItem extends AttendanceToday {
  attendanceId: string;
  checkInAt: string;
  evidence: ('CHECK_IN' | 'CHECK_OUT')[];
}

export interface AttendanceHistoryResponse extends Paginated<AttendanceHistoryItem> {
  range: { from: string; to: string };
}
