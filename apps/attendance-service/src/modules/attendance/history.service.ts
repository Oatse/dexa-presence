import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma.service';
import { CLOCK, type Clock } from './attendance.service';
import { durationSeconds, status, workDate } from './attendance.rules';

export type HistoryQuery = {
  page?: unknown;
  limit?: unknown;
  from?: unknown;
  to?: unknown;
  sort?: unknown;
  order?: unknown;
};
const day = 86_400_000;
const invalid = () => new BadRequestException({ code: 'VALIDATION_FAILED' });
export function attendanceOrder(
  query: HistoryQuery,
): Prisma.AttendanceOrderByWithRelationInput[] | undefined {
  const { sort, order = 'asc' } = query;
  if (
    (query.order !== undefined && sort === undefined) ||
    (order !== 'asc' && order !== 'desc') ||
    (sort !== undefined &&
      sort !== 'workDate' &&
      sort !== 'checkIn' &&
      sort !== 'checkOut')
  )
    throw invalid();
  if (sort === undefined) return undefined;
  const key: Prisma.AttendanceOrderByWithRelationInput =
    sort === 'workDate'
      ? { workDate: order }
      : sort === 'checkIn'
        ? { checkInAt: order }
        : { checkOutAt: { sort: order, nulls: 'last' } };
  return [key, { id: 'asc' }];
}
function date(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw invalid();
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value ||
    value < '1000-01-01'
  )
    throw invalid();
  return value;
}
function integer(value: unknown, fallback: number, max: number) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) throw invalid();
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result > max) throw invalid();
  return result;
}

export function historyRange(query: HistoryQuery, today: string) {
  const to = date(query.to ?? today);
  const from = date(
    query.from ??
      new Date(Date.parse(to) - 29 * day).toISOString().slice(0, 10),
  );
  const span = (Date.parse(to) - Date.parse(from)) / day;
  const page = integer(query.page, 1, Number.MAX_SAFE_INTEGER);
  const limit = integer(query.limit, 10, 100);
  if (span < 0 || span >= 366 || !Number.isSafeInteger((page - 1) * limit))
    throw invalid();
  return { from, to, page, limit };
}

@Injectable()
export class HistoryService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async history(actor: string, query: HistoryQuery) {
    const orderBy = attendanceOrder(query);
    const today = workDate(this.clock());
    const { from, to, page, limit } = historyRange(query, today);
    const where = {
      employeeId: actor,
      workDate: { gte: new Date(from), lte: new Date(to) },
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.attendance.count({ where }),
      this.prisma.attendance.findMany({
        where,
        orderBy: orderBy ?? [{ workDate: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        include: {
          evidences: { where: { deletedAt: null }, select: { type: true } },
        },
      }),
    ]);
    return {
      data: rows.map((row) => {
        const session = {
          ...row,
          workDate: row.workDate.toISOString().slice(0, 10),
        };
        return {
          attendanceId: row.id,
          workDate: session.workDate,
          status: status(session, today),
          checkInAt: row.checkInAt,
          checkOutAt: row.checkOutAt,
          durationSeconds: durationSeconds(session),
          evidence: row.evidences.map((item) => item.type),
        };
      }),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
      range: { from, to },
    };
  }
}
