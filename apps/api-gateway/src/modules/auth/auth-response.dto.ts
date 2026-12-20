import { ApiProperty } from '@nestjs/swagger';
import type { AuthResponse } from '@dexa/contracts';

export class AuthResponseDto implements AuthResponse {
  @ApiProperty({ example: '00000000-0000-4000-8000-000000000002' })
  employeeId!: string;

  @ApiProperty({ example: 'EMP-000002' })
  nik!: string;

  @ApiProperty({ example: 'Budi Santoso' })
  fullName!: string;

  @ApiProperty({ example: '2026-12-01', format: 'date' })
  joinDate!: string;

  @ApiProperty({ enum: ['EMPLOYEE', 'HR_ADMIN'], example: 'EMPLOYEE' })
  role!: AuthResponse['role'];

  @ApiProperty({ example: false })
  mustChangePassword!: boolean;

  @ApiProperty({
    example: 'fictional-csrf-token',
    description: 'Send as X-CSRF-Token on authenticated mutations.',
  })
  csrfToken!: string;
}
