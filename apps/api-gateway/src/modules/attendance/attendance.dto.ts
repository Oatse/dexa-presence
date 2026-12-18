import { ApiProperty } from '@nestjs/swagger';
import type {
  AttendanceStatus,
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
