import {
  Controller,
  Get,
  Query,
  Req,
  SetMetadata,
  ServiceUnavailableException,
} from '@nestjs/common';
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
  MonitoringTodayRow,
  MonitoringSummary,
} from '@dexa/contracts';
import { reportingQuery } from './reporting-query';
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
  @ApiQuery({ name: 'q', required: false, maxLength: 100 })
  @ApiQuery({ name: 'departmentId', required: false, format: 'uuid' })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['BELUM_ABSEN', 'SEDANG_BEKERJA', 'SELESAI'],
  })
  @Get('today')
  @ApiQuery({
    name: 'sort',
    required: false,
    enum: [
      'name',
      'nik',
      'department',
      'status',
      'checkIn',
      'checkOut',
      'duration',
    ],
  })
  @ApiQuery({ name: 'order', required: false, enum: ['asc', 'desc'] })
  async today(
    @Req() req: AuthRequest,
    @Query() query: Record<string, unknown> = {},
  ): Promise<MonitoringTodayResponse> {
    const { values, page, limit } = reportingQuery(
      query,
      ['q', 'departmentId', 'status', 'page', 'limit', 'sort', 'order'],
      ['BELUM_ABSEN', 'SEDANG_BEKERJA', 'SELESAI'],
      [
        'name',
        'nik',
        'department',
        'status',
        'checkIn',
        'checkOut',
        'duration',
      ],
    );
    const roster = await this.roster(req, values);
    const data = roster.data.filter(
      (row) => !values.status || row.status === values.status,
    );
    const total = data.length;
    if (values.sort) {
      const statusOrder = ['BELUM_ABSEN', 'SEDANG_BEKERJA', 'SELESAI'];
      const value = (row: MonitoringTodayRow) => {
        switch (values.sort) {
          case 'name':
            return row.fullName;
          case 'nik':
            return row.nik;
          case 'department':
            return row.department;
          case 'status':
            return statusOrder.indexOf(row.status);
          case 'checkIn':
            return row.checkInAt === null ? null : Date.parse(row.checkInAt);
          case 'checkOut':
            return row.checkOutAt === null ? null : Date.parse(row.checkOutAt);
          default:
            return row.durationSeconds;
        }
      };
      data.sort((a, b) => {
        const left = value(a),
          right = value(b);
        if (left === null && right !== null) return 1;
        if (left !== null && right === null) return -1;
        const comparison =
          typeof left === 'string' && typeof right === 'string'
            ? left.localeCompare(right, 'id')
            : Number(left) - Number(right);
        return (
          comparison * (values.order === 'desc' ? -1 : 1) ||
          a.nik.localeCompare(b.nik)
        );
      });
    }
    return {
      workDate: roster.workDate,
      data: data.slice((page - 1) * limit, page * limit),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  @ApiQuery({ name: 'q', required: false, maxLength: 100 })
  @ApiQuery({ name: 'departmentId', required: false, format: 'uuid' })
  @Get('summary')
  @ApiOkResponse({
    description: 'Counts across the entire filtered eligible roster.',
  })
  async summary(
    @Req() req: AuthRequest,
    @Query() query: Record<string, unknown>,
  ): Promise<MonitoringSummary> {
    const { values } = reportingQuery(query, ['q', 'departmentId'], []);
    const roster = await this.roster(req, values);
    return {
      workDate: roster.workDate,
      total: roster.data.length,
      belumAbsen: roster.data.filter((row) => row.status === 'BELUM_ABSEN')
        .length,
      sedangBekerja: roster.data.filter(
        (row) => row.status === 'SEDANG_BEKERJA',
      ).length,
      selesai: roster.data.filter((row) => row.status === 'SELESAI').length,
    };
  }

  private async roster(req: AuthRequest, query: Record<string, string>) {
    // shortcut: gateway pages the whole eligible roster per request; fine for hundreds of employees, move filtering into a reporting read model beyond that.
    const employees: EligibleEmployee[] = [];
    const filters = Object.fromEntries(
      ['q', 'departmentId'].flatMap((key) =>
        query[key] === undefined ? [] : [[key, query[key]]],
      ),
    );
    let page = 1;
    let totalPages: number;
    do {
      const batch = await this.client.eligible<Paginated<EligibleEmployee>>(
        String(page),
        '100',
        req.id,
        filters,
      );
      employees.push(...batch.data);
      totalPages = batch.meta.totalPages;
      page++;
    } while (page <= totalPages);
    const data: MonitoringTodayRow[] = [];
    let workDate = '';
    // Even an empty roster must contact Attendance: an outage is never a successful zero count.
    for (
      let offset = 0;
      offset < Math.max(employees.length, 1);
      offset += 100
    ) {
      const slice = employees.slice(offset, offset + 100);
      const batch = await this.client.attendance<AttendanceTodayBatch>(
        {
          method: 'POST',
          path: '/today/batch',
          data: { employeeIds: slice.map((employee) => employee.employeeId) },
        },
        req.actor.employeeId,
        req.id,
      );
      if (workDate && batch.workDate !== workDate)
        throw new ServiceUnavailableException({ code: 'UPSTREAM_UNAVAILABLE' });
      workDate = batch.workDate;
      const rows = new Map(batch.rows.map((row) => [row.employeeId, row]));
      data.push(
        ...slice.map((employee) => ({
          ...employee,
          ...(rows.get(employee.employeeId) ?? {
            attendanceId: null,
            status: 'BELUM_ABSEN' as const,
            checkInAt: null,
            checkOutAt: null,
            durationSeconds: null,
            evidence: [],
            expiredEvidence: [],
          }),
        })),
      );
    }
    return { workDate, data };
  }
}
