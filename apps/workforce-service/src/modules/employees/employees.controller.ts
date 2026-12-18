import { Controller, Get, HttpException, Query } from '@nestjs/common';
import type { EligibleEmployee, Paginated } from '@dexa/contracts';
import { PrismaService } from '../../prisma.service';

@Controller('internal/employees')
export class EmployeesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('eligible')
  async eligible(
    @Query('page') pageValue = '1',
    @Query('limit') limitValue = '10',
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
    const where = {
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
        nik: `EMP-${String(employee.employeeNumber).padStart(6, '0')}`,
        fullName: employee.fullName,
        department: employee.department.name,
      })),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }
}
