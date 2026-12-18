import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { EligibleEmployee, Paginated } from '@dexa/contracts';
import { isUUID } from 'class-validator';
import { EmployeesService, nik, directoryWhere } from './employees.service';
import { PrismaService } from '../../prisma.service';

@Controller('internal/employees')
export class EmployeesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly employees: EmployeesService,
  ) {}

  @Get('eligible')
  async eligible(
    @Query('page') pageValue = '1',
    @Query('limit') limitValue = '10',
    @Query() query: Record<string, unknown> = {},
  ): Promise<Paginated<EligibleEmployee>> {
    const page = Number(pageValue);
    const limit = Number(limitValue);
    if (
      !/^\d+$/.test(pageValue) ||
      !/^\d+$/.test(limitValue) ||
      !Number.isSafeInteger(page) ||
      page < 1 ||
      !Number.isSafeInteger((page - 1) * limit) ||
      limit < 1 ||
      // Must match the Attendance batch limit in apps/attendance-service/src/modules/attendance/attendance.controller.ts.
      limit > 100
    )
      throw new HttpException({ code: 'VALIDATION_FAILED' }, 400);
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
    }).format(new Date());
    const filters = { ...query };
    delete filters.page;
    delete filters.limit;
    const where = {
      ...directoryWhere(filters),
      status: 'ACTIVE' as const,
      joinDate: { lte: new Date(`${today}T00:00:00.000Z`) },
    };
    const [total, employees] = await this.prisma.$transaction([
      this.prisma.employee.count({ where }),
      this.prisma.employee.findMany({
        where,
        orderBy: { employeeNumber: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
        include: { department: true },
      }),
    ]);
    return {
      data: employees.map((employee) => ({
        employeeId: employee.id,
        nik: nik(employee.employeeNumber),
        fullName: employee.fullName,
        department: employee.department.name,
      })),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }
  @Get('ids')
  async ids(@Query() query: Record<string, unknown>) {
    const rows = await this.prisma.employee.findMany({
      where: directoryWhere(query),
      select: { id: true },
      orderBy: { employeeNumber: 'asc' },
      // Must match the Attendance records employeeIds limit.
      take: 1001,
    });
    if (rows.length > 1000)
      throw new HttpException({ code: 'VALIDATION_FAILED' }, 400);
    return rows.map((row) => row.id);
  }

  @Post('batch')
  @HttpCode(200)
  async batch(@Body() body: unknown) {
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).some((key) => key !== 'ids') ||
      !('ids' in body) ||
      !Array.isArray(body.ids) ||
      // Must match Gateway directory batch size.
      body.ids.length > 100 ||
      !body.ids.every((id: unknown) => typeof id === 'string' && isUUID(id))
    )
      throw new HttpException({ code: 'VALIDATION_FAILED' }, 400);
    const rows = await this.prisma.employee.findMany({
      where: { id: { in: body.ids as string[] } },
      include: { department: true },
    });
    return rows.map((row) => ({
      employeeId: row.id,
      nik: nik(row.employeeNumber),
      fullName: row.fullName,
      department: row.department.name,
      status: row.status,
    }));
  }

  @Get() list(@Query() query: Record<string, unknown>) {
    return this.employees.list(query);
  }
  @Post() create(@Body() body: unknown) {
    return this.employees.create(body);
  }
  @Get(':id') get(@Param('id') id: string) {
    return this.employees.get(id);
  }
  @Patch(':id') update(@Param('id') id: string, @Body() body: unknown) {
    return this.employees.update(id, body);
  }
  @Delete(':id')
  @HttpCode(204)
  async deactivate(@Param('id') id: string) {
    await this.employees.status(id, false);
  }
  @Post(':id/reset-password')
  @HttpCode(200)
  resetPassword(@Param('id') id: string) {
    return this.employees.resetPassword(id);
  }
  @Post(':id/activate')
  @HttpCode(200)
  activate(@Param('id') id: string) {
    return this.employees.status(id, true);
  }
}
