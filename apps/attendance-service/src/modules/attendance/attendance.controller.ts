import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Post,
} from '@nestjs/common';
import { AttendanceService } from './attendance.service';

// Behind InternalTokenGuard: the Gateway is the only caller and sets the actor from the session.
function required(value: string | undefined) {
  if (!value) throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  return value;
}

@Controller('internal/attendances')
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get('today')
  today(@Headers('x-actor-employee-id') actor?: string) {
    return this.attendance.today(required(actor));
  }

  @Post('check-in')
  checkIn(
    @Headers('x-actor-employee-id') actor?: string,
    @Headers('idempotency-key') key?: string,
    @Body() photo?: unknown,
  ) {
    if (!Buffer.isBuffer(photo) || !photo.length)
      throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    return this.attendance.checkIn(required(actor), required(key), photo);
  }
}
