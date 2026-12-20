import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma.service';
import { isUUID } from '../../common/uuid';
import { CLOCK, type Clock } from './attendance.service';
import {
  durationSeconds,
  evidenceTypes,
  status,
  workDate,
} from './attendance.rules';
import {
  attendanceOrder,
  historyRange,
  type HistoryQuery,
} from './history.service';

const invalid = () => new BadRequestException({ code: 'VALIDATION_FAILED' });
const include = {
  evidences: { select: { type: true, deletedAt: true } },
} as const;
type Row = Prisma.AttendanceGetPayload<{ include: typeof include }>;
function record(row: Row, today: string) {
  const date = row.workDate.toISOString().slice(0, 10);
  return {
    employeeId: row.employeeId,
    attendanceId: row.id,
    workDate: date,
    status: status({ ...row, workDate: date }, today),
    checkInAt: row.checkInAt,
    checkOutAt: row.checkOutAt,
    durationSeconds: durationSeconds({ ...row, workDate: date }),
    ...evidenceTypes(row.evidences),
  };
}

@Injectable()
export class RecordsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(query: HistoryQuery & { status?: unknown }, body: unknown) {
    if (
      Object.keys(query).some(
        (key) =>
          !['from', 'to', 'page', 'limit', 'status', 'sort', 'order'].includes(
            key,
          ),
      )
    )
      throw invalid();
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).some((key) => key !== 'employeeIds')
    )
      throw invalid();
    const ids = 'employeeIds' in body ? body.employeeIds : undefined;
    if (
      ids !== undefined &&
      (!Array.isArray(ids) ||
        // Must match Workforce ids lookup limit.
        ids.length > 1000 ||
        !ids.every((id: unknown) => typeof id === 'string' && isUUID(id)))
    )
      throw invalid();
    if (
      query.status !== undefined &&
      (typeof query.status !== 'string' ||
        !['SELESAI', 'SEDANG_BEKERJA', 'BELUM_LENGKAP'].includes(query.status))
    )
      throw invalid();
    const orderBy = attendanceOrder(query);
    const today = workDate(this.clock());
    const { from, to, page, limit } = historyRange(query, today);
    const conditions: Prisma.AttendanceWhereInput[] = [
      { workDate: { gte: new Date(from), lte: new Date(to) } },
    ];
    if (ids !== undefined)
      conditions.push({ employeeId: { in: ids as string[] } });
    if (query.status === 'SELESAI')
      conditions.push({ checkOutAt: { not: null } });
    if (query.status === 'SEDANG_BEKERJA')
      conditions.push({ checkOutAt: null, workDate: new Date(today) });
    if (query.status === 'BELUM_LENGKAP')
      conditions.push({ checkOutAt: null, workDate: { lt: new Date(today) } });
    const where = { AND: conditions };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.attendance.count({ where }),
      this.prisma.attendance.findMany({
        where,
        include,
        orderBy: orderBy ?? [
          { workDate: 'desc' },
          { checkInAt: 'desc' },
          { id: 'desc' },
        ],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      data: rows.map((row) => record(row, today)),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
      range: { from, to },
    };
  }

  async detail(id: string, actor: string, role: string) {
    if (
      !isUUID(id) ||
      !isUUID(actor) ||
      !['EMPLOYEE', 'HR_ADMIN'].includes(role)
    )
      throw invalid();
    const row = await this.prisma.attendance.findFirst({
      where: { id, ...(role === 'HR_ADMIN' ? {} : { employeeId: actor }) },
      include: {
        evidences: {
          select: {
            type: true,
            deletedAt: true,
            latitude: true,
            longitude: true,
            accuracyM: true,
            altitudeM: true,
            deviceCapturedAt: true,
          },
        },
      },
    });
    if (!row) throw new NotFoundException({ code: 'NOT_FOUND' });
    const location = (type: 'CHECK_IN' | 'CHECK_OUT') => {
      const evidence = row.evidences.find(
        (item) => item.type === type && item.deletedAt === null,
      );
      if (
        !evidence ||
        evidence.latitude === null ||
        evidence.longitude === null ||
        evidence.accuracyM === null
      )
        return null;
      return {
        latitude: evidence.latitude.toNumber(),
        longitude: evidence.longitude.toNumber(),
        accuracyM: evidence.accuracyM.toNumber(),
        altitudeM: evidence.altitudeM?.toNumber() ?? null,
        deviceCapturedAt: evidence.deviceCapturedAt?.toISOString() ?? null,
      };
    };
    return {
      ...record(row, workDate(this.clock())),
      checkInLocation: location('CHECK_IN'),
      checkOutLocation: location('CHECK_OUT'),
    };
  }
}
