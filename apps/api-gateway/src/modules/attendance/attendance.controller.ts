import {
  BadRequestException,
  CallHandler,
  Controller,
  ExecutionContext,
  Get,
  Headers,
  HttpException,
  Injectable,
  PayloadTooLargeException,
  Post,
  Param,
  Res,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { isUUID } from 'class-validator';
import type { AttendanceToday, AttendanceReceipt } from '@dexa/contracts';
import {
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { InternalClient } from '../../clients/internal.client';
import { problem, ProblemDto } from '../../common/problem.dto';
import type { AuthRequest } from '../../common/session.guard';
import {
  AttendanceTodayDto,
  CheckInReceiptDto,
  CheckOutReceiptDto,
} from './attendance.dto';

// Must match the Attendance raw body limit in apps/attendance-service/src/app.module.ts.
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

/** Multer stops reading at the size limit, so the Gateway never buffers an oversized photo. */
@Injectable()
class PhotoUpload extends FileInterceptor('photo', {
  limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 0, parts: 1 },
}) {
  override async intercept(context: ExecutionContext, next: CallHandler) {
    try {
      return await super.intercept(context, next);
    } catch (error) {
      if (error instanceof PayloadTooLargeException)
        throw new HttpException({ code: 'FILE_TOO_LARGE' }, 413);
      if (error instanceof BadRequestException)
        throw new HttpException({ code: 'VALIDATION_FAILED' }, 400);
      throw error;
    }
  }
}

@ApiTags('Attendance')
@ApiExtraModels(ProblemDto)
@ApiCookieAuth('dp_session')
@problem(401, 'UNAUTHENTICATED')
@problem(403, 'PASSWORD_CHANGE_REQUIRED or CSRF_REJECTED')
@problem(429, 'RATE_LIMITED')
@problem(503, 'UPSTREAM_UNAVAILABLE')
@problem(504, 'UPSTREAM_TIMEOUT')
@Controller('attendances')
export class AttendanceController {
  constructor(private readonly client: InternalClient) {}

  @ApiOperation({
    summary: "Today's attendance for the signed-in employee",
    description:
      'Business date and times follow Asia/Jakarta (WIB); instants are UTC ISO 8601.',
  })
  @ApiOkResponse({ type: AttendanceTodayDto })
  @Get('me/today')
  today(@Req() req: AuthRequest): Promise<AttendanceToday> {
    return this.client.attendance<AttendanceToday>(
      { method: 'GET', path: '/today' },
      req.actor.employeeId,
      req.id,
    );
  }

  @ApiOperation({ summary: 'Read a check-in or check-out photo (owner or HR)' })
  @ApiParam({ name: 'attendanceId', format: 'uuid' })
  @ApiParam({ name: 'type', enum: ['check-in', 'check-out'] })
  @ApiOkResponse({
    content: { 'image/jpeg': { schema: { type: 'string', format: 'binary' } } },
    headers: {
      'Cache-Control': {
        schema: { type: 'string', example: 'private, no-store' },
      },
      'X-Content-Type-Options': {
        schema: { type: 'string', example: 'nosniff' },
      },
    },
  })
  @problem(400, 'VALIDATION_FAILED')
  @problem(404, 'NOT_FOUND: unavailable photo or access denied')
  @Get(':attendanceId/evidences/:type')
  async evidence(
    @Req() req: AuthRequest,
    @Param('attendanceId') id: string,
    @Param('type') type: string,
    @Res() res: Response,
  ) {
    if (!isUUID(id) || (type !== 'check-in' && type !== 'check-out'))
      throw new HttpException({ code: 'VALIDATION_FAILED' }, 400);
    const bytes = await this.client.attendance<Buffer>(
      {
        method: 'GET',
        path: `/${id}/evidences/${type === 'check-in' ? 'CHECK_IN' : 'CHECK_OUT'}`,
        responseType: 'arraybuffer',
        headers: { 'X-Actor-Role': req.actor.role },
      },
      req.actor.employeeId,
      req.id,
    );
    res
      .set({
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      .send(bytes);
  }

  @ApiOperation({
    summary: 'Check in with a fresh camera photo',
    description:
      'The server records the time. Retrying with the same Idempotency-Key and photo returns the original receipt without a new record.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['photo'],
      properties: {
        photo: {
          type: 'string',
          format: 'binary',
          description: 'One JPEG, at most 3 MB and 12 megapixels.',
        },
      },
    },
  })
  @ApiHeader({
    name: 'Origin',
    required: true,
    example: 'http://127.0.0.1:8080',
  })
  @ApiHeader({
    name: 'X-CSRF-Token',
    required: true,
    example: 'fictional-csrf-token',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID v4, generated once per confirmed capture.',
    example: '3b241101-e2bb-4255-8caf-4136c566a962',
  })
  @ApiCreatedResponse({
    type: CheckInReceiptDto,
    description: 'Recorded, or an identical retry of a recorded check-in.',
  })
  @problem(400, 'VALIDATION_FAILED: missing photo or invalid Idempotency-Key')
  @problem(
    409,
    'ALREADY_CHECKED_IN, or IDEMPOTENCY_CONFLICT when the key was used with another photo',
  )
  @problem(413, 'FILE_TOO_LARGE (over 3 MB) or IMAGE_TOO_LARGE (over 12 MP)')
  @problem(415, 'UNSUPPORTED_IMAGE: not a decodable JPEG')
  @Post('check-in')
  @UseInterceptors(PhotoUpload)
  checkIn(
    @Req() req: AuthRequest,
    @Headers('idempotency-key') key?: string,
    @UploadedFile() photo?: { buffer: Buffer },
  ): Promise<AttendanceReceipt> {
    return this.submit('check-in', req, key, photo);
  }

  @ApiOperation({
    summary: 'Check out with a fresh camera photo',
    description:
      'The server records the time. Retrying with the same Idempotency-Key and photo returns the original receipt without a new record.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['photo'],
      properties: {
        photo: {
          type: 'string',
          format: 'binary',
          description: 'One JPEG, at most 3 MB and 12 megapixels.',
        },
      },
    },
  })
  @ApiHeader({
    name: 'Origin',
    required: true,
    example: 'http://127.0.0.1:8080',
  })
  @ApiHeader({
    name: 'X-CSRF-Token',
    required: true,
    example: 'fictional-csrf-token',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID v4, generated once per confirmed capture.',
    example: '3b241101-e2bb-4255-8caf-4136c566a962',
  })
  @ApiCreatedResponse({
    type: CheckOutReceiptDto,
    description: 'Recorded, or an identical retry of a recorded check-out.',
  })
  @problem(400, 'VALIDATION_FAILED: missing photo or invalid Idempotency-Key')
  @problem(
    409,
    'NOT_CHECKED_IN, ALREADY_CHECKED_OUT, or IDEMPOTENCY_CONFLICT when the key was used with another photo',
  )
  @problem(413, 'FILE_TOO_LARGE (over 3 MB) or IMAGE_TOO_LARGE (over 12 MP)')
  @problem(415, 'UNSUPPORTED_IMAGE: not a decodable JPEG')
  @Post('check-out')
  @UseInterceptors(PhotoUpload)
  checkOut(
    @Req() req: AuthRequest,
    @Headers('idempotency-key') key?: string,
    @UploadedFile() photo?: { buffer: Buffer },
  ): Promise<AttendanceReceipt> {
    return this.submit('check-out', req, key, photo);
  }

  private submit(
    action: 'check-in' | 'check-out',
    req: AuthRequest,
    key?: string,
    photo?: { buffer: Buffer },
  ): Promise<AttendanceReceipt> {
    if (!photo?.buffer.length || !key || !isUUID(key, 4))
      throw new HttpException({ code: 'VALIDATION_FAILED' }, 400);
    return this.client.attendance<AttendanceReceipt>(
      {
        method: 'POST',
        path: `/${action}`,
        data: photo.buffer,
        headers: {
          'Content-Type': 'image/jpeg',
          'Idempotency-Key': key.toLowerCase(),
        },
      },
      req.actor.employeeId,
      req.id,
    );
  }
}
