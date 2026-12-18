import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma.service';
import { durationSeconds, Session, status, workDate } from './attendance.rules';

export const CLOCK = Symbol('CLOCK');
export type Clock = () => Date;

// A DATE column round-trips through Prisma as UTC midnight of that date.
const dateColumn = (date: string) => new Date(`${date}T00:00:00.000Z`);

@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async checkIn(employeeId: string, now = this.clock()) {
    try {
      return await this.prisma.$transaction((tx) =>
        tx.attendance.create({
          data: {
            employeeId,
            workDate: dateColumn(workDate(now)),
            checkInAt: now,
          },
        }),
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new ConflictException({ code: 'ALREADY_CHECKED_IN' });
      throw error;
    }
  }

  checkOut(employeeId: string, now = this.clock()) {
    const where = { employeeId, workDate: dateColumn(workDate(now)) };
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.attendance.updateMany({
        where: { ...where, checkOutAt: null },
        data: { checkOutAt: now },
      });
      const row = await tx.attendance.findUnique({
        where: { employeeId_workDate: where },
      });
      // An open row here means its check-in committed after this update ran.
      if (count === 0 || !row)
        throw new ConflictException({
          code: row?.checkOutAt ? 'ALREADY_CHECKED_OUT' : 'NOT_CHECKED_IN',
        });
      return row;
    });
  }

  async today(employeeId: string, now = this.clock()) {
    const today = workDate(now);
    const row = await this.prisma.attendance.findUnique({
      where: {
        employeeId_workDate: { employeeId, workDate: dateColumn(today) },
      },
    });
    const session: Session | null = row && { ...row, workDate: today };
    return {
      workDate: today,
      status: status(session, today),
      checkInAt: row?.checkInAt ?? null,
      checkOutAt: row?.checkOutAt ?? null,
      durationSeconds: session && durationSeconds(session),
    };
  }
}
