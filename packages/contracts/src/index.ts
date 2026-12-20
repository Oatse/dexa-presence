export interface AuthResponse {
  employeeId: string;
  nik: string;
  fullName: string;
  joinDate: string;
  role: AccountRole;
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
  expiredEvidence: ('CHECK_IN' | 'CHECK_OUT')[];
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
  expiredEvidence: ('CHECK_IN' | 'CHECK_OUT')[];
}

export interface AttendanceHistoryResponse extends Paginated<AttendanceHistoryItem> {
  range: { from: string; to: string };
}

export interface Department {
  id: string;
  code: string;
  name: string;
}
export type EmployeeStatus = 'ACTIVE' | 'INACTIVE';
export type AccountRole = 'EMPLOYEE' | 'HR_ADMIN';
export interface Employee {
  id: string;
  nik: string;
  fullName: string;
  workEmail: string;
  department: Department;
  jobTitle: string;
  joinDate: string;
  status: EmployeeStatus;
  role: AccountRole;
  deactivatedAt: string | null;
}
/** Body of POST /employees and, with every field optional, PATCH /employees/:id. */
export interface EmployeeInput {
  fullName: string;
  workEmail: string;
  departmentId: string;
  jobTitle: string;
  joinDate: string;
}
/** The temporary password appears only in this response; only its hash is stored. */
export interface EmployeeCreated {
  employee: Employee;
  temporaryPassword: string;
}

/** Query of GET /monitoring/today and /monitoring/summary; filters apply before pagination. */
export interface MonitoringTodayQuery {
  q?: string;
  departmentId?: string;
  status?: Exclude<AttendanceStatus, 'BELUM_LENGKAP'>;
  page?: number;
  limit?: number;
}
/** Counts over the whole filtered roster for the WIB business date, not one page. */
export interface MonitoringSummary {
  workDate: string;
  total: number;
  belumAbsen: number;
  sedangBekerja: number;
  selesai: number;
}
/** One submitted attendance with the employee's current directory data. */
export interface AttendanceRecord {
  attendanceId: string;
  workDate: string;
  status: Exclude<AttendanceStatus, 'BELUM_ABSEN'>;
  checkInAt: string;
  checkOutAt: string | null;
  durationSeconds: number | null;
  evidence: ('CHECK_IN' | 'CHECK_OUT')[];
  expiredEvidence: ('CHECK_IN' | 'CHECK_OUT')[];
  employee: {
    employeeId: string;
    nik: string;
    fullName: string;
    department: string;
    status: EmployeeStatus;
  };
}
/** GET /attendances (HR): q, departmentId, status, from, to, page, limit. */
export interface AttendanceRecordsResponse extends Paginated<AttendanceRecord> {
  range: { from: string; to: string };
}

/** Optional, untrusted device metadata attached to one attendance evidence. */
export interface AttendanceLocation {
  latitude: number;
  longitude: number;
  accuracyM: number;
  altitudeM: number | null;
  deviceCapturedAt: string | null;
}

/** GET /attendances/:id only; lists do not expose location. */
export interface AttendanceDetail extends AttendanceRecord {
  checkInLocation: AttendanceLocation | null;
  checkOutLocation: AttendanceLocation | null;
}
