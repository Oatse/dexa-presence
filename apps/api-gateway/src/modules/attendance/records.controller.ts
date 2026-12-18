import {
  Controller,
  Get,
  Param,
  Query,
  Req,
  SetMetadata,
  ServiceUnavailableException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type {
  AttendanceRecord,
  AttendanceRecordsResponse,
  Paginated,
} from '@dexa/contracts';
import { InternalClient } from '../../clients/internal.client';
import type { AuthRequest } from '../../common/session.guard';
import { problem } from '../../common/problem.dto';
import {
  emptyHistoryRange,
  invalidQuery,
  reportingQuery,
} from '../monitoring/reporting-query';

type DirectoryRow = AttendanceRecord['employee'];
type InternalRecord = Omit<AttendanceRecord, 'employee'> & {
  employeeId: string;
};

@ApiTags('Attendance')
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
  @SetMetadata('auth:role', 'HR_ADMIN')
  @ApiOkResponse({
    description:
      'Submitted attendance including inactive employees, using current directory data.',
  })
  async list(
    @Req() req: AuthRequest,
    @Query() query: Record<string, unknown>,
  ): Promise<AttendanceRecordsResponse> {
    const { values, page, limit } = reportingQuery(
      query,
      ['q', 'departmentId', 'status', 'from', 'to', 'page', 'limit'],
      ['SEDANG_BEKERJA', 'SELESAI', 'BELUM_LENGKAP'],
    );
    const range = emptyHistoryRange(values);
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
      if (!employeeIds.length)
        return {
          data: [],
          meta: { page, limit, total: 0, totalPages: 0 },
          range,
        };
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
  @ApiOkResponse({ description: 'Attendance detail for its owner or HR.' })
  async detail(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ): Promise<AttendanceRecord> {
    if (!isUUID(id)) throw invalidQuery();
    const row = await this.client.attendance<InternalRecord>(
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

  private async join(
    rows: InternalRecord[],
    requestId: string,
  ): Promise<AttendanceRecord[]> {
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
