import { Controller, Get, Query, Req, SetMetadata } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiExtraModels,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type {
  AttendanceTodayBatch,
  EligibleEmployee,
  MonitoringTodayResponse,
  Paginated,
} from '@dexa/contracts';
import { InternalClient } from '../../clients/internal.client';
import type { AuthRequest } from '../../common/session.guard';
import { problem, ProblemDto } from '../../common/problem.dto';

@ApiTags('Monitoring')
@ApiCookieAuth('dp_session')
@ApiExtraModels(ProblemDto)
@problem(400, 'VALIDATION_FAILED')
@problem(401, 'UNAUTHENTICATED')
@problem(403, 'FORBIDDEN or PASSWORD_CHANGE_REQUIRED')
@problem(429, 'RATE_LIMITED')
@problem(503, 'UPSTREAM_UNAVAILABLE')
@problem(504, 'UPSTREAM_TIMEOUT')
@SetMetadata('auth:role', 'HR_ADMIN')
@Controller('monitoring')
export class MonitoringController {
  constructor(private readonly client: InternalClient) {}

  @ApiOperation({
    summary: "Today's attendance for eligible active employees (HR only)",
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
  @ApiOkResponse({
    description: 'Paginated eligible roster with attendance and WIB workDate.',
    schema: {
      type: 'object',
      required: ['data', 'meta', 'workDate'],
      properties: {
        workDate: { type: 'string', format: 'date' },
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
            properties: {
              employeeId: { type: 'string', format: 'uuid' },
              nik: { type: 'string' },
              fullName: { type: 'string' },
              department: { type: 'string' },
              attendanceId: { type: 'string', format: 'uuid', nullable: true },
              status: {
                type: 'string',
                enum: [
                  'BELUM_ABSEN',
                  'SEDANG_BEKERJA',
                  'SELESAI',
                  'BELUM_LENGKAP',
                ],
              },
              checkInAt: {
                type: 'string',
                format: 'date-time',
                nullable: true,
              },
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
            },
          },
        },
      },
    },
  })
  @Get('today')
  async today(
    @Req() req: AuthRequest,
    @Query('page') page = '1',
    @Query('limit') limit = '10',
  ): Promise<MonitoringTodayResponse> {
    const employees = await this.client.eligible<Paginated<EligibleEmployee>>(
      page,
      limit,
      req.id,
    );
    const batch = employees.data.length
      ? await this.client.attendance<AttendanceTodayBatch>(
          {
            method: 'POST',
            path: '/today/batch',
            data: {
              employeeIds: employees.data.map(
                (employee) => employee.employeeId,
              ),
            },
          },
          req.actor.employeeId,
          req.id,
        )
      : {
          workDate: new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Jakarta',
          }).format(new Date()),
          rows: [],
        };
    const rows = new Map(batch.rows.map((row) => [row.employeeId, row]));
    return {
      ...employees,
      workDate: batch.workDate,
      data: employees.data.map((employee) => ({
        ...employee,
        ...(rows.get(employee.employeeId) ?? {
          attendanceId: null,
          status: 'BELUM_ABSEN' as const,
          checkInAt: null,
          checkOutAt: null,
          durationSeconds: null,
          evidence: [],
        }),
      })),
    };
  }
}
