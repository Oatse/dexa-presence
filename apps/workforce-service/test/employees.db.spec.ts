import { verify } from '@node-rs/argon2';
import type { Prisma } from '../src/generated/prisma/client';
import { EmployeesController } from '../src/modules/employees/employees.controller';
import { AuthRedis } from '../src/modules/auth/auth.redis';
import { EmployeesService } from '../src/modules/employees/employees.service';
import { PrismaService } from '../src/prisma.service';

const url = process.env.WORKFORCE_TEST_DATABASE_URL;
// Same opt-in as attendance DB tests: unit runs must not connect to MySQL.
const suite = url ? describe : describe.skip;
suite('employee provisioning on MySQL (WORKFORCE_TEST_DATABASE_URL)', () => {
  let prisma: PrismaService;
  let service: EmployeesService;
  let departmentId: string;
  const body = (suffix = 'one') => ({
    fullName: 'Synthetic Employee',
    workEmail: `employee-${suffix}@example.com`,
    departmentId,
    jobTitle: 'Test',
    joinDate: '2026-12-18',
  });
  beforeAll(async () => {
    if (!url || new URL(url).pathname !== '/workforce_shadow')
      throw new Error(
        'WORKFORCE_TEST_DATABASE_URL must target workforce_shadow',
      );
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    service = new EmployeesService(prisma, {
      client: { del: () => Promise.resolve(1) },
    } as unknown as AuthRedis);
  });
  afterAll(async () => {
    await prisma?.$disconnect();
  });
  beforeEach(async () => {
    jest.restoreAllMocks();
    await prisma.account.deleteMany();
    await prisma.employee.deleteMany();
    await prisma.department.deleteMany();
    departmentId = (
      await prisma.department.create({
        data: { code: 'TEST', name: 'Synthetic' },
      })
    ).id;
  });
  it('filters eligible before paging, includes inactive ids and reads current names/departments in a batch', async () => {
    const controller = new EmployeesController(prisma, service);
    const active = await service.create({
      ...body('active'),
      joinDate: '2020-01-01',
    });
    const inactive = await service.create({
      ...body('inactive'),
      joinDate: '2020-01-01',
    });
    await service.status(inactive.employee.id, false);
    const other = await prisma.department.create({
      data: { code: 'OTHER', name: 'Transferred' },
    });
    await service.update(inactive.employee.id, {
      fullName: 'Renamed inactive',
      departmentId: other.id,
    });
    const eligible = await controller.eligible('1', '1', {
      q: 'employee-active@',
      departmentId,
    });
    expect(eligible.data.map((row) => row.employeeId)).toEqual([
      active.employee.id,
    ]);
    expect(eligible.meta.total).toBe(1);
    expect(
      (await controller.eligible('1', '10', { q: inactive.employee.nik })).data,
    ).toEqual([]);
    expect(
      await controller.ids({
        q: inactive.employee.nik,
        departmentId: other.id,
      }),
    ).toEqual([inactive.employee.id]);
    expect(await controller.batch({ ids: [inactive.employee.id] })).toEqual([
      {
        employeeId: inactive.employee.id,
        nik: inactive.employee.nik,
        fullName: 'Renamed inactive',
        department: 'Transferred',
        status: 'INACTIVE',
      },
    ]);
  });

  it('issues ten distinct MySQL-generated NIKs concurrently', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, n) => service.create(body(String(n)))),
    );
    expect(new Set(results.map((result) => result.employee.nik)).size).toBe(10);
    expect(await prisma.employee.count()).toBe(10);
    expect(await prisma.account.count()).toBe(10);
  });
  it('sorts department names and full names before paging, breaking ties by NIK ascending', async () => {
    const other = await prisma.department.create({
      data: { code: 'ALPHA', name: 'Alpha' },
    });
    const first = (await service.create({ ...body('first'), fullName: 'Same' }))
      .employee;
    const second = (
      await service.create({ ...body('second'), fullName: 'Same' })
    ).employee;
    const alpha = (
      await service.create({
        ...body('alpha'),
        departmentId: other.id,
        fullName: 'Zed',
      })
    ).employee;
    expect(
      (await service.list({ sort: 'department' })).data.map((row) => row.id),
    ).toEqual([alpha.id, first.id, second.id]);
    expect(
      (await service.list({ sort: 'department', order: 'desc' })).data.map(
        (row) => row.id,
      ),
    ).toEqual([first.id, second.id, alpha.id]);
    expect(
      (await service.list({ sort: 'name', order: 'desc' })).data.map(
        (row) => row.id,
      ),
    ).toEqual([alpha.id, first.id, second.id]);
    expect(
      (
        await service.list({ sort: 'department', limit: '1', page: '2' })
      ).data.map((row) => row.id),
    ).toEqual([first.id]);
  });
  it('rejects duplicate email including different case without extra rows', async () => {
    await service.create(body());
    for (const workEmail of [body().workEmail, body().workEmail.toUpperCase()])
      await expect(
        service.create({ ...body(), workEmail }),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'EMAIL_TAKEN' },
      });
    expect(await prisma.employee.count()).toBe(1);
    expect(await prisma.account.count()).toBe(1);
  });
  it('rolls back employee creation if account creation fails', async () => {
    const transaction = prisma.$transaction.bind(prisma);
    jest
      .spyOn(prisma, '$transaction')
      .mockImplementationOnce(
        (run: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
          transaction((tx) =>
            run(
              new Proxy(tx, {
                get: (target, property) =>
                  property === 'account'
                    ? {
                        create: () =>
                          Promise.reject(new Error('forced account failure')),
                      }
                    : (Reflect.get(target, property) as unknown),
              }),
            ),
          ),
      );
    await expect(service.create(body())).rejects.toThrow(
      'forced account failure',
    );
    expect(await prisma.employee.count()).toBe(0);
    expect(await prisma.account.count()).toBe(0);
  });
  it('reset replaces the password hash and atomically increments the session version', async () => {
    const created = await service.create(body());
    const where = { employeeId: created.employee.id };
    await prisma.account.update({
      where,
      data: { mustChangePassword: false, passwordChangedAt: new Date() },
    });
    const before = await prisma.account.findUniqueOrThrow({ where });
    const reset = await service.resetPassword(created.employee.id);
    const after = await prisma.account.findUniqueOrThrow({ where });
    expect(after.sessionVersion).toBe(before.sessionVersion + 1);
    expect(after.mustChangePassword).toBe(true);
    expect(after.passwordChangedAt).toBeNull();
    expect(await verify(after.passwordHash, reset.temporaryPassword)).toBe(
      true,
    );
    expect(await verify(after.passwordHash, created.temporaryPassword)).toBe(
      false,
    );
  });
  it('stores only an Argon2id hash and revokes sessions once per status transition', async () => {
    const { employee, temporaryPassword } = await service.create(body());
    const account = () =>
      prisma.account.findUniqueOrThrow({ where: { employeeId: employee.id } });
    const stored = await account();
    expect(temporaryPassword).toMatch(/^[^0O1lI]{12}$/);
    expect(stored.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await verify(stored.passwordHash, temporaryPassword)).toBe(true);
    expect(
      JSON.stringify(await prisma.employee.findMany()) +
        JSON.stringify(await prisma.account.findMany()),
    ).not.toContain(temporaryPassword);
    expect(stored).toMatchObject({
      role: 'EMPLOYEE',
      mustChangePassword: true,
    });
    await service.status(employee.id, false);
    await service.status(employee.id, false);
    expect((await account()).sessionVersion).toBe(stored.sessionVersion + 1);
    expect(await service.get(employee.id)).toMatchObject({
      status: 'INACTIVE',
      deactivatedAt: expect.any(String) as string,
    });
    await service.status(employee.id, true);
    await service.status(employee.id, true);
    expect((await account()).sessionVersion).toBe(stored.sessionVersion + 2);
    expect(await service.get(employee.id)).toMatchObject({
      status: 'ACTIVE',
      deactivatedAt: null,
      nik: employee.nik,
    });
  });
});
