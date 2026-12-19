import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Param,
  Res,
  HttpCode,
} from '@nestjs/common';
import type { Response } from 'express';
import { isUUID } from '../../common/uuid';
import { parseLocation } from './location';
import { AttendanceService } from './attendance.service';

// Behind InternalTokenGuard: the Gateway is the only caller and sets the actor from the session.
function required(value: string | undefined) {
  if (!value) throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  return value;
}
function jpeg(body: unknown) {
  if (!Buffer.isBuffer(body) || !body.length)
    throw new BadRequestException({ code: 'VALIDATION_FAILED' });
  return body;
}

@Controller('internal/attendances')
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get('today')
  today(@Headers('x-actor-employee-id') actor?: string) {
    return this.attendance.today(required(actor));
  }

  @Post('today/batch')
  @HttpCode(200)
  batch(@Body() body: unknown) {
    if (
      !body ||
      typeof body !== 'object' ||
      !('employeeIds' in body) ||
      !Array.isArray(body.employeeIds) ||
      // Must match the Workforce roster page limit in apps/workforce-service/src/modules/employees/employees.controller.ts.
      body.employeeIds.length > 100 ||
      !body.employeeIds.every(
        (id: unknown) => typeof id === 'string' && isUUID(id),
      )
    )
      throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    return this.attendance.todayBatch(body.employeeIds as string[]);
  }

  @Get(':id/evidences/:type')
  async evidence(
    @Param('id') id: string,
    @Param('type') type: string,
    @Headers('x-actor-employee-id') actor: string,
    @Headers('x-actor-role') role: string,
    @Res() res: Response,
  ) {
    if (!isUUID(id) || (type !== 'CHECK_IN' && type !== 'CHECK_OUT'))
      throw new BadRequestException({ code: 'VALIDATION_FAILED' });
    const bytes = await this.attendance.evidence(id, type, actor, role);
    res
      .set({
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      .send(bytes);
  }

  @Post('check-in')
  checkIn(
    @Headers('x-actor-employee-id') actor?: string,
    @Headers('idempotency-key') key?: string,
    @Body() photo?: unknown,
    @Headers('x-attendance-location') location?: string,
  ) {
    return this.attendance.checkIn(
      required(actor),
      required(key),
      jpeg(photo),
      undefined,
      parseLocation(location),
    );
  }
  @Post('check-out')
  checkOut(
    @Headers('x-actor-employee-id') actor?: string,
    @Headers('idempotency-key') key?: string,
    @Body() photo?: unknown,
    @Headers('x-attendance-location') location?: string,
  ) {
    return this.attendance.checkOut(
      required(actor),
      required(key),
      jpeg(photo),
      undefined,
      parseLocation(location),
    );
  }
}
