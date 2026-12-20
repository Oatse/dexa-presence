import { randomInt } from 'node:crypto';
import { HttpException, Injectable } from '@nestjs/common';
import { Algorithm, hash } from '@node-rs/argon2';
import { isEmail, isUUID } from 'class-validator';
import type {
  Employee,
  EmployeeCreated,
  EmployeeInput,
  Paginated,
} from '@dexa/contracts';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma.service';
import { AuthRedis } from '../auth/auth.redis';

const include = { department: true, account: true } as const;
type Row = Prisma.EmployeeGetPayload<{ include: typeof include }>;
const fail = (code = 'VALIDATION_FAILED', status = 400): never => {
  throw new HttpException({ code }, status);
};
export const nik = (number: number) => `EMP-${String(number).padStart(6, '0')}`;
export function directoryWhere(
  query: Record<string, unknown>,
): Prisma.EmployeeWhereInput {
  if (
    Object.keys(query).some((key) => !['q', 'departmentId'].includes(key)) ||
    Object.values(query).some((value) => typeof value !== 'string')
  )
    fail();
  const q = (query.q as string | undefined)?.trim() ?? '';
  const departmentId = query.departmentId as string | undefined;
  if (q.length > 100 || (departmentId !== undefined && !isUUID(departmentId)))
    fail();
  const match = /^(?:EMP-)?(\d+)$/i.exec(q);
  const number = match ? Number(match[1]) : NaN;
  return {
    ...(departmentId ? { departmentId } : {}),
    ...(q
      ? {
          OR: [
            { fullName: { contains: q } },
            { workEmail: { contains: q } },
            ...(Number.isSafeInteger(number) && number <= 4294967295
              ? [{ employeeNumber: number }]
              : []),
          ],
        }
      : {}),
  } satisfies Prisma.EmployeeWhereInput;
}
function generateTemporaryPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  return Array.from(
    { length: 12 },
    () => alphabet[randomInt(alphabet.length)],
  ).join('');
}
function employee(row: Row): Employee {
  if (!row.account) throw new Error('Employee account missing');
  return {
    id: row.id,
    nik: nik(row.employeeNumber),
    fullName: row.fullName,
    workEmail: row.workEmail,
    department: {
      id: row.department.id,
      code: row.department.code,
      name: row.department.name,
    },
    jobTitle: row.jobTitle,
    joinDate: row.joinDate.toISOString().slice(0, 10),
    status: row.status,
    role: row.account.role,
    deactivatedAt: row.deactivatedAt?.toISOString() ?? null,
  };
}
function input(value: unknown, partial: boolean): Partial<EmployeeInput> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
  const body = value as Record<string, unknown>;
  const fields = [
    'fullName',
    'workEmail',
    'departmentId',
    'jobTitle',
    'joinDate',
  ];
  if (
    !Object.keys(body).length ||
    Object.keys(body).some((key) => !fields.includes(key))
  )
    fail();
  const result: Record<string, string> = {};
  for (const key of fields) {
    if (!(key in body) && partial) continue;
    const raw = body[key];
    if (typeof raw !== 'string') fail();
    const text = (raw as string).trim();
    if (!text || text.length > 191) fail();
    result[key] = key === 'workEmail' ? text.toLowerCase() : text;
  }
  if (result.workEmail !== undefined && !isEmail(result.workEmail)) fail();
  if (result.departmentId !== undefined && !isUUID(result.departmentId)) fail();
  if (
    result.joinDate !== undefined &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(result.joinDate) ||
      !Number.isFinite(Date.parse(result.joinDate)) ||
      new Date(result.joinDate).toISOString().slice(0, 10) !== result.joinDate)
  )
    fail();
  return result;
}

@Injectable()
export class EmployeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: AuthRedis,
  ) {}

  departments() {
    return this.prisma.department.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, code: true, name: true },
    });
  }

  async list(query: Record<string, unknown>): Promise<Paginated<Employee>> {
    if (
      Object.keys(query).some(
        (key) =>
          ![
            'q',
            'departmentId',
            'status',
            'page',
            'limit',
            'sort',
            'order',
          ].includes(key),
      ) ||
      Object.values(query).some((value) => typeof value !== 'string')
    )
      fail();
    const {
      q: raw = '',
      departmentId,
      status = 'ACTIVE',
      page: p = '1',
      limit: l = '10',
      sort,
      order = 'asc',
    } = query as Record<string, string>;
    const q = raw.trim();
    const page = Number(p),
      limit = Number(l);
    if (
      q.length > 100 ||
      (query.order !== undefined && sort === undefined) ||
      !['asc', 'desc'].includes(order) ||
      (sort !== undefined &&
        !['name', 'nik', 'email', 'department', 'joinDate', 'status'].includes(
          sort,
        )) ||
      (departmentId !== undefined && !isUUID(departmentId)) ||
      !['ACTIVE', 'INACTIVE', 'ALL'].includes(status) ||
      !/^\d+$/.test(p) ||
      !/^\d+$/.test(l) ||
      !Number.isSafeInteger(page) ||
      page < 1 ||
      limit < 1 ||
      limit > 100 ||
      !Number.isSafeInteger((page - 1) * limit)
    )
      fail();
    const where: Prisma.EmployeeWhereInput = {
      ...directoryWhere({
        q: raw,
        ...(departmentId === undefined ? {} : { departmentId }),
      }),
      ...(status === 'ALL' ? {} : { status: status as 'ACTIVE' | 'INACTIVE' }),
    };
    const direction = order as Prisma.SortOrder;
    const sorts: Record<string, Prisma.EmployeeOrderByWithRelationInput> = {
      name: { fullName: direction },
      nik: { employeeNumber: direction },
      email: { workEmail: direction },
      department: { department: { name: direction } },
      joinDate: { joinDate: direction },
      status: { status: direction },
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.employee.count({ where }),
      this.prisma.employee.findMany({
        where,
        include,
        orderBy: sort
          ? [sorts[sort]!, { employeeNumber: 'asc' }]
          : { employeeNumber: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      data: rows.map(employee),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  private async target(
    id: string,
    tx: Prisma.TransactionClient = this.prisma,
    protect = false,
  ) {
    if (!isUUID(id)) fail();
    const row = await tx.employee.findUnique({ where: { id }, include });
    if (!row) return fail('NOT_FOUND', 404);
    if (protect && row.account?.role === 'HR_ADMIN') fail('FORBIDDEN', 403);
    return row;
  }
  async get(id: string) {
    return employee(await this.target(id));
  }

  private async write<T>(run: (tx: Prisma.TransactionClient) => Promise<T>) {
    try {
      return await this.prisma.$transaction(run);
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error) {
        if (error.code === 'P2002') fail('EMAIL_TAKEN', 409);
        if (error.code === 'P2003') fail();
      }
      throw error;
    }
  }
  // An unknown department fails the foreign key (P2003) inside write().
  private data(value: unknown, partial: boolean) {
    const body = input(value, partial);
    return {
      ...body,
      ...(body.joinDate
        ? { joinDate: new Date(`${body.joinDate}T00:00:00.000Z`) }
        : {}),
    };
  }
  async create(value: unknown): Promise<EmployeeCreated> {
    const data = this.data(value, false);
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await hash(temporaryPassword, {
      algorithm: Algorithm.Argon2id,
    });
    const row = await this.write(async (tx) => {
      const created = await tx.employee.create({
        data: data as Prisma.EmployeeUncheckedCreateInput,
      });
      await tx.account.create({
        data: {
          employeeId: created.id,
          passwordHash,
          role: 'EMPLOYEE',
          mustChangePassword: true,
        },
      });
      return this.target(created.id, tx);
    });
    return { employee: employee(row), temporaryPassword };
  }
  async resetPassword(id: string): Promise<EmployeeCreated> {
    const row = await this.target(id, this.prisma, true);
    if (row.status !== 'ACTIVE') fail('EMPLOYEE_INACTIVE', 409);
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await hash(temporaryPassword, {
      algorithm: Algorithm.Argon2id,
    });
    // Re-check ACTIVE in the write itself: a deactivation may commit after the read above.
    const { count } = await this.prisma.account.updateMany({
      where: { employeeId: id, employee: { status: 'ACTIVE' } },
      data: {
        passwordHash,
        mustChangePassword: true,
        passwordChangedAt: null,
        sessionVersion: { increment: 1 },
      },
    });
    if (count !== 1) fail('EMPLOYEE_INACTIVE', 409);
    // People usually ask for a reset after locking themselves out; the new password must work now.
    // Best effort: the reset is committed, and an unreachable Redis also blocks login itself.
    await this.redis.client.del(`auth:fail:${id}`).catch(() => undefined);
    return { employee: employee(row), temporaryPassword };
  }
  async update(id: string, value: unknown) {
    await this.target(id, this.prisma, true);
    const data = this.data(value, true);
    return this.write(async (tx) =>
      employee(
        await tx.employee.update({
          where: { id },
          data,
          include,
        }),
      ),
    );
  }
  async status(id: string, active: boolean) {
    return this.write(async (tx) => {
      await this.target(id, tx, true);
      const result = await tx.employee.updateMany({
        where: { id, status: active ? 'INACTIVE' : 'ACTIVE' },
        data: {
          status: active ? 'ACTIVE' : 'INACTIVE',
          deactivatedAt: active ? null : new Date(),
        },
      });
      if (result.count)
        await tx.account.update({
          where: { employeeId: id },
          data: { sessionVersion: { increment: 1 } },
        });
      return employee(await this.target(id, tx));
    });
  }
}
