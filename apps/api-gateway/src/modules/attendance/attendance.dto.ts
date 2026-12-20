import { ApiProperty } from '@nestjs/swagger';
import type {
  AttendanceStatus,
  AttendanceLocation,
  AttendanceDetail,
  AttendanceRecord,
  AttendanceToday,
  CheckInReceipt,
  CheckOutReceipt,
} from '@dexa/contracts';

export class AttendanceTodayDto implements AttendanceToday {
  @ApiProperty({ example: '2026-12-18', description: 'Business date in WIB.' })
  workDate!: string;

  @ApiProperty({
    enum: ['BELUM_ABSEN', 'SEDANG_BEKERJA', 'SELESAI', 'BELUM_LENGKAP'],
    example: 'SEDANG_BEKERJA',
  })
  status!: AttendanceStatus;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-12-18T01:00:00.000Z',
  })
  checkInAt!: string | null;

  @ApiProperty({ type: String, nullable: true, example: null })
  checkOutAt!: string | null;

  @ApiProperty({ type: Number, nullable: true, example: null })
  durationSeconds!: number | null;
}

export class CheckInReceiptDto implements CheckInReceipt {
  @ApiProperty({ example: '00000000-0000-4000-8000-0000000000a1' })
  attendanceId!: string;

  @ApiProperty({ enum: ['CHECK_IN'], example: 'CHECK_IN' })
  type!: 'CHECK_IN';

  @ApiProperty({ example: '2026-12-18T01:00:00.000Z' })
  occurredAt!: string;
}

export class CheckOutReceiptDto implements CheckOutReceipt {
  @ApiProperty({ example: '00000000-0000-4000-8000-0000000000a1' })
  attendanceId!: string;

  @ApiProperty({ enum: ['CHECK_OUT'], example: 'CHECK_OUT' })
  type!: 'CHECK_OUT';

  @ApiProperty({ example: '2026-12-18T10:00:00.000Z' })
  occurredAt!: string;
}

export class AttendanceLocationDto implements AttendanceLocation {
  @ApiProperty({ example: -6.255011, minimum: -90, maximum: 90 })
  latitude!: number;

  @ApiProperty({ example: 106.799087, minimum: -180, maximum: 180 })
  longitude!: number;

  @ApiProperty({ example: 12, minimum: 0, maximum: 1000000 })
  accuracyM!: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 55,
    minimum: -12000,
    maximum: 100000,
  })
  altitudeM!: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-12-17T11:02:40.000Z',
    description: 'Untrusted device time; never the attendance event time.',
  })
  deviceCapturedAt!: string | null;
}

export class AttendanceRecordDto implements AttendanceRecord {
  @ApiProperty({
    format: 'uuid',
    example: '00000000-0000-4000-8000-0000000000a1',
  })
  attendanceId!: string;

  @ApiProperty({ example: '2026-12-18' })
  workDate!: string;

  @ApiProperty({ enum: ['SEDANG_BEKERJA', 'SELESAI', 'BELUM_LENGKAP'] })
  status!: AttendanceDetail['status'];

  @ApiProperty({ example: '2026-12-18T01:00:00.000Z' })
  checkInAt!: string;

  @ApiProperty({ type: String, nullable: true, example: null })
  checkOutAt!: string | null;

  @ApiProperty({ type: Number, nullable: true, example: null })
  durationSeconds!: number | null;

  @ApiProperty({ type: [String], enum: ['CHECK_IN', 'CHECK_OUT'] })
  evidence!: AttendanceDetail['evidence'];

  @ApiProperty({ type: [String], enum: ['CHECK_IN', 'CHECK_OUT'] })
  expiredEvidence!: AttendanceDetail['expiredEvidence'];

  @ApiProperty({
    type: 'object',
    required: ['employeeId', 'nik', 'fullName', 'department', 'status'],
    properties: {
      employeeId: { type: 'string', format: 'uuid' },
      nik: { type: 'string', example: 'EMP-000002' },
      fullName: { type: 'string', example: 'Synthetic Employee' },
      department: { type: 'string', example: 'Synthetic Department' },
      status: { type: 'string', enum: ['ACTIVE', 'INACTIVE'] },
    },
  })
  employee!: AttendanceDetail['employee'];
}

export class AttendanceDetailDto
  extends AttendanceRecordDto
  implements AttendanceDetail
{
  @ApiProperty({
    type: AttendanceLocationDto,
    nullable: true,
    description: 'Optional device-reported location; not proof of presence.',
  })
  checkInLocation!: AttendanceLocation | null;

  @ApiProperty({ type: AttendanceLocationDto, nullable: true })
  checkOutLocation!: AttendanceLocation | null;
}
