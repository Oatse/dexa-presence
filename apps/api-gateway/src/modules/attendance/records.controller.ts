import {
  Controller,
  Get,
  Header,
  Param,
  Query,
  Req,
  SetMetadata,
  ServiceUnavailableException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import {
  ApiCookieAuth,
  ApiExtraModels,
  ApiOkResponse,
  ApiQuery,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import type {
  AttendanceRecord,
  AttendanceDetail,
  AttendanceRecordsResponse,
  Paginated,
} from '@dexa/contracts';
import { AttendanceDetailDto, AttendanceRecordDto } from './attendance.dto';
import { InternalClient } from '../../clients/internal.client';
import type { AuthRequest } from '../../common/session.guard';
import { problem } from '../../common/problem.dto';
import { invalidQuery, reportingQuery } from '../monitoring/reporting-query';

type DirectoryRow = AttendanceRecord['employee'];
type InternalRecord = Omit<AttendanceRecord, 'employee'> & {
  employeeId: string;
};

@ApiTags('Attendance')
@ApiExtraModels(AttendanceRecordDto)
@ApiCookieAuth('dp_session')
@problem(400, 'VALIDATION_FAILED')
@problem(401, 'UNAUTHENTICATED')
@problem(403, 'FORBIDDEN or PASSWORD_CHANGE_REQUIRED')
@problem(404, 'NOT_FOUND')
@problem(503, 'UPSTREAM_UNAVAILABLE')
@problem(504, 'UPSTREAM_TIMEOUT')
@Controller('attendances')
export class RecordsController {
  constructor(private readonly client: InternalClient) {}

  @ApiQuery({ name: 'q', required: false, maxLength: 100 })
  @ApiQuery({ name: 'departmentId', required: false, format: 'uuid' })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['SEDANG_BEKERJA', 'SELESAI', 'BELUM_LENGKAP'],
  })
  @ApiQuery({ name: 'from', required: false, format: 'date' })
  @ApiQuery({ name: 'to', required: false, format: 'date' })
  @ApiQuery({ name: 'page', required: false, type: Number, minimum: 1 })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    minimum: 1,
    maximum: 100,
  })
  @Get()
  @ApiQuery({
    name: 'sort',
    required: false,
    enum: ['workDate', 'checkIn', 'checkOut'],
  })
  @ApiQuery({ name: 'order', required: false, enum: ['asc', 'desc'] })
  @SetMetadata('auth:role', 'HR_ADMIN')
  @ApiOkResponse({
    description:
      'Submitted attendance including inactive employees, using current directory data.',
    schema: {
      type: 'object',
      required: ['data', 'meta', 'range'],
      properties: {
        data: {
          type: 'array',
          items: { $ref: getSchemaPath(AttendanceRecordDto) },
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
        range: {
          type: 'object',
          required: ['from', 'to'],
          properties: {
            from: { type: 'string', format: 'date' },
            to: { type: 'string', format: 'date' },
          },
        },
      },
    },
  })
  async list(
    @Req() req: AuthRequest,
    @Query() query: Record<string, unknown>,
  ): Promise<AttendanceRecordsResponse> {
    const { values } = reportingQuery(
      query,
      [
        'q',
        'departmentId',
        'status',
        'from',
        'to',
        'page',
        'limit',
        'sort',
        'order',
      ],
      ['SEDANG_BEKERJA', 'SELESAI', 'BELUM_LENGKAP'],
      ['workDate', 'checkIn', 'checkOut'],
    );
    const { q, departmentId, ...attendanceQuery } = values;
    let employeeIds: string[] | undefined;
    if (q !== undefined || departmentId !== undefined) {
      employeeIds = await this.client.workforce<string[]>(
        {
          method: 'GET',
          path: '/employees/ids',
          params: {
            ...(q === undefined ? {} : { q }),
            ...(departmentId === undefined ? {} : { departmentId }),
          },
        },
        req.id,
      );
    }
    const result = await this.client.attendance<
      Paginated<InternalRecord> & { range: { from: string; to: string } }
    >(
      {
        method: 'POST',
        path: `/records?${new URLSearchParams(attendanceQuery)}`,
        data: employeeIds === undefined ? {} : { employeeIds },
      },
      req.actor.employeeId,
      req.id,
    );
    return { ...result, data: await this.join(result.data, req.id) };
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({
    type: AttendanceDetailDto,
    description: 'Attendance detail for its owner or HR; private, no-store.',
  })
  async detail(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ): Promise<AttendanceDetail> {
    if (!isUUID(id)) throw invalidQuery();
    const row = await this.client.attendance<
      InternalRecord &
        Pick<AttendanceDetail, 'checkInLocation' | 'checkOutLocation'>
    >(
      {
        method: 'GET',
        path: `/${id}`,
        headers: { 'X-Actor-Role': req.actor.role },
      },
      req.actor.employeeId,
      req.id,
    );
    return (await this.join([row], req.id))[0]!;
  }

  private async join<T extends InternalRecord>(
    rows: T[],
    requestId: string,
  ): Promise<(Omit<T, 'employeeId'> & { employee: DirectoryRow })[]> {
    if (!rows.length) return [];
    const employees = await this.client.workforce<DirectoryRow[]>(
      {
        method: 'POST',
        path: '/employees/batch',
        // Must match Workforce directory batch limit (the public page is at most 100).
        data: { ids: [...new Set(rows.map((row) => row.employeeId))] },
      },
      requestId,
    );
    const directory = new Map(
      employees.map((employee) => [employee.employeeId, employee]),
    );
    return rows.map(({ employeeId, ...row }) => {
      const employee = directory.get(employeeId);
      if (!employee) throw new ServiceUnavailableException();
      return { ...row, employee };
    });
  }
}
