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
