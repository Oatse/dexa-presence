import { Controller, Get, Query, Req } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiExtraModels,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { AttendanceHistoryResponse } from '@dexa/contracts';
import { InternalClient } from '../../clients/internal.client';
import type { AuthRequest } from '../../common/session.guard';
import { problem, ProblemDto } from '../../common/problem.dto';
import { reportingQuery } from '../monitoring/reporting-query';

@ApiTags('Attendance')
@ApiCookieAuth('dp_session')
@ApiExtraModels(ProblemDto)
@problem(400, 'VALIDATION_FAILED')
@problem(401, 'UNAUTHENTICATED')
@problem(403, 'PASSWORD_CHANGE_REQUIRED')
@problem(429, 'RATE_LIMITED')
@problem(503, 'UPSTREAM_UNAVAILABLE')
@problem(504, 'UPSTREAM_TIMEOUT')
@Controller('attendances')
export class HistoryController {
  constructor(private readonly client: InternalClient) {}

  @ApiOperation({
    summary:
      'Personal attendance history, inclusive WIB dates (maximum 366 days)',
  })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    minimum: 1,
    example: 1,
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    minimum: 1,
    maximum: 100,
    example: 10,
  })
  @ApiQuery({
    name: 'from',
    required: false,
    type: String,
    format: 'date',
    description: 'Defaults to to minus 29 days.',
  })
  @ApiQuery({
    name: 'to',
    required: false,
    type: String,
    format: 'date',
    description: 'Defaults to today in WIB.',
  })
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['data', 'meta', 'range'],
      properties: {
        range: {
          type: 'object',
          required: ['from', 'to'],
          properties: {
            from: { type: 'string', format: 'date' },
            to: { type: 'string', format: 'date' },
          },
        },
        meta: {
          type: 'object',
          required: ['page', 'limit', 'total', 'totalPages'],
          properties: Object.fromEntries(
            ['page', 'limit', 'total', 'totalPages'].map((key) => [
              key,
              { type: 'integer' },
            ]),
          ),
        },
        data: {
          type: 'array',
          items: {
            type: 'object',
            required: [
              'attendanceId',
              'workDate',
              'status',
              'checkInAt',
              'checkOutAt',
              'durationSeconds',
              'evidence',
              'expiredEvidence',
            ],
            properties: {
              attendanceId: { type: 'string', format: 'uuid' },
              workDate: { type: 'string', format: 'date' },
              status: {
                type: 'string',
                enum: ['SEDANG_BEKERJA', 'SELESAI', 'BELUM_LENGKAP'],
              },
              checkInAt: { type: 'string', format: 'date-time' },
              checkOutAt: {
                type: 'string',
                format: 'date-time',
                nullable: true,
              },
              durationSeconds: { type: 'integer', nullable: true },
              evidence: {
                type: 'array',
                items: { type: 'string', enum: ['CHECK_IN', 'CHECK_OUT'] },
              },
              expiredEvidence: {
                type: 'array',
                items: { type: 'string', enum: ['CHECK_IN', 'CHECK_OUT'] },
              },
            },
          },
        },
      },
    },
  })
  @Get('me')
  @ApiQuery({
    name: 'sort',
    required: false,
    enum: ['workDate', 'checkIn', 'checkOut'],
  })
  @ApiQuery({ name: 'order', required: false, enum: ['asc', 'desc'] })
  history(
    @Req() req: AuthRequest,
    @Query() query: Record<string, unknown>,
  ): Promise<AttendanceHistoryResponse> {
    const { values } = reportingQuery(
      query,
      ['page', 'limit', 'from', 'to', 'sort', 'order'],
      [],
      ['workDate', 'checkIn', 'checkOut'],
    );
    const params = new URLSearchParams(values);
    return this.client.attendance<AttendanceHistoryResponse>(
      { method: 'GET', path: `/history?${params}` },
      req.actor.employeeId,
      req.id,
    );
  }
}
