import type { EmployeeCreated, Employee, Paginated } from '@dexa/contracts';
import 'reflect-metadata';
import { verify } from '@node-rs/argon2';
import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { EmployeesController } from '../src/modules/employees/employees.controller';
import { DepartmentsController } from '../src/modules/employees/departments.controller';
import { AuthRedis } from '../src/modules/auth/auth.redis';
import { EmployeesService } from '../src/modules/employees/employees.service';
import { PrismaService } from '../src/prisma.service';

const id = '00000000-0000-4000-8000-000000000042';
const department = { id, code: 'TEST', name: 'Synthetic' };
const body = {
  fullName: ' Synthetic ',
  workEmail: ' SYNTHETIC@example.com ',
  departmentId: id,
  jobTitle: ' Developer ',
  joinDate: '2026-12-18',
};
const row = () => ({
  id,
  employeeNumber: 42,
  fullName: 'Synthetic',
  workEmail: 'synthetic@example.com',
  department,
  jobTitle: 'Developer',
  joinDate: new Date('2026-12-18'),
  status: 'ACTIVE',
  deactivatedAt: null as Date | null,
  account: { role: 'EMPLOYEE', sessionVersion: 0 },
});
let current = row();
const prisma = {
  employee: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    updateMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  department: { findUnique: jest.fn(), findMany: jest.fn() },
  account: { create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
  $transaction: (run: ((tx: unknown) => unknown) | Promise<unknown>[]) =>
    typeof run === 'function' ? run(prisma) : Promise.all(run),
};
const redisDel = jest.fn();
describe('employee CRUD', () => {
  let app: INestApplication<Server>;
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [EmployeesController, DepartmentsController],
      providers: [
        EmployeesService,
        { provide: PrismaService, useValue: prisma },
        { provide: AuthRedis, useValue: { client: { del: redisDel } } },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    await app.init();
  });
  afterAll(() => app.close());
  beforeEach(() => {
    jest.resetAllMocks();
    current = row();
    prisma.employee.findUnique.mockImplementation(() =>
      Promise.resolve(current),
    );
    prisma.employee.findMany.mockResolvedValue([current]);
    prisma.employee.count.mockResolvedValue(1);
    prisma.department.findUnique.mockResolvedValue(department);
    prisma.department.findMany.mockResolvedValue([department]);
    prisma.employee.create.mockResolvedValue(current);
    prisma.employee.update.mockResolvedValue(current);
    prisma.employee.updateMany.mockImplementation(
      ({
        where,
        data,
      }: {
        where: { status: string };
        data: { status: string; deactivatedAt: Date | null };
      }) => {
        if (where.status !== current.status)
          return Promise.resolve({ count: 0 });
        Object.assign(current, data);
        return Promise.resolve({ count: 1 });
      },
    );
    prisma.account.update.mockImplementation(() => {
      current.account.sessionVersion++;
      return Promise.resolve(current.account);
    });
  });
  it.each(['role', 'nik', 'status', 'employeeNumber', 'temporaryPassword'])(
    'rejects injected %s',
    async (key) => {
      await request(app.getHttpServer())
        .post('/internal/employees')
        .send({ ...body, [key]: 'injected' })
        .expect(400, { code: 'VALIDATION_FAILED' });
      expect(prisma.employee.create).not.toHaveBeenCalled();
    },
  );
  it.each([
    { fullName: '' },
    { workEmail: 'bad' },
    { joinDate: '2026-02-30' },
    { departmentId: 'bad' },
    { jobTitle: 'x'.repeat(192) },
    { fullName: null },
  ])('validates %j', async (patch) => {
    await request(app.getHttpServer())
      .post('/internal/employees')
      .send({ ...body, ...patch })
      .expect(400);
  });
  it('rejects missing department, empty patch and unknown query keys', async () => {
    prisma.employee.create.mockRejectedValueOnce({ code: 'P2003' });
    await request(app.getHttpServer())
      .post('/internal/employees')
      .send(body)
      .expect(400);
    await request(app.getHttpServer())
      .patch(`/internal/employees/${id}`)
      .send({})
      .expect(400);
    await request(app.getHttpServer())
      .patch(`/internal/employees/${id}`)
      .send({ role: 'HR_ADMIN' })
      .expect(400, { code: 'VALIDATION_FAILED' });
    for (const query of [
      'unknown=1',
      'status=bad',
      'limit=101',
      'page=0',
      'q=' + 'a'.repeat(101),
      'q=a&q=b',
      'departmentId=bad',
      'page=1.5',
    ])
      await request(app.getHttpServer())
        .get('/internal/employees?' + query)
        .expect(400);
  });
  it.each(['EMP-000042', '000042', '42'])(
    'parses NIK %s and retains HR in the directory',
    async (q) => {
      current.account.role = 'HR_ADMIN';
      const res = await request(app.getHttpServer())
        .get('/internal/employees')
        .query({ q })
        .expect(200);
      expect((res.body as Paginated<Employee>).data[0]).toMatchObject({
        nik: 'EMP-000042',
        role: 'HR_ADMIN',
      });
      expect(prisma.employee.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            status: 'ACTIVE',
            OR: [
              { fullName: { contains: q } },
              { workEmail: { contains: q } },
              { employeeNumber: 42 },
            ],
          },
          take: 10,
          skip: 0,
        }),
      );
    },
  );
  it('validates sorting and orders allowlisted fields with an ascending NIK tie-breaker', async () => {
    for (const query of [
      'sort=unknown',
      'order=asc',
      'sort=name&order=bad',
      'sort=name&sort=email',
      'sort=name&order=asc&order=desc',
    ]) {
      await request(app.getHttpServer())
        .get('/internal/employees?' + query)
        .expect(400, { code: 'VALIDATION_FAILED' });
    }
    expect(prisma.employee.findMany).not.toHaveBeenCalled();
    for (const [sort, field] of Object.entries({
      name: 'fullName',
      nik: 'employeeNumber',
      email: 'workEmail',
      joinDate: 'joinDate',
      status: 'status',
    })) {
      await request(app.getHttpServer())
        .get('/internal/employees')
        .query({ sort, order: 'desc' })
        .expect(200);
      expect(prisma.employee.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          orderBy: [{ [field]: 'desc' }, { employeeNumber: 'asc' }],
        }),
      );
    }
    await request(app.getHttpServer())
      .get('/internal/employees?sort=department')
      .expect(200);
    expect(prisma.employee.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        orderBy: [{ department: { name: 'asc' } }, { employeeNumber: 'asc' }],
      }),
    );
    await request(app.getHttpServer()).get('/internal/employees').expect(200);
    expect(prisma.employee.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderBy: { employeeNumber: 'asc' } }),
    );
  });
  it('normalizes create input, provisions an account and exposes password only on create', async () => {
    const created = await request(app.getHttpServer())
      .post('/internal/employees')
      .send(body)
      .expect(201);
    expect((created.body as EmployeeCreated).temporaryPassword).toMatch(
      /^[^0O1lI]{12}$/,
    );
    expect(prisma.employee.create).toHaveBeenCalledWith({
      data: {
        ...body,
        fullName: 'Synthetic',
        workEmail: 'synthetic@example.com',
        jobTitle: 'Developer',
        joinDate: new Date('2026-12-18'),
      },
    });
    expect(prisma.account.create).toHaveBeenCalledWith({
      data: {
        employeeId: id,
        role: 'EMPLOYEE',
        mustChangePassword: true,
        passwordHash: expect.stringMatching(/^\$argon2id\$/) as string,
      },
    });
    const get = await request(app.getHttpServer())
      .get(`/internal/employees/${id}`)
      .expect(200);
    expect(get.body).not.toHaveProperty('temporaryPassword');
    expect(get.body).not.toHaveProperty('account');
  });
  it('resets with an Argon2id hash, forced change and revocation, and clears the lockout', async () => {
    prisma.account.updateMany.mockResolvedValue({ count: 1 });
    redisDel.mockResolvedValue(1);
    const response = await request(app.getHttpServer())
      .post(`/internal/employees/${id}/reset-password`)
      .expect(200);
    const issued = response.body as EmployeeCreated;
    expect(issued.employee.id).toBe(id);
    expect(issued.temporaryPassword).toMatch(/^[^0O1lI]{12}$/);
    const [call] = prisma.account.updateMany.mock.calls[0] as [
      { data: { passwordHash: string } },
    ];
    expect(prisma.account.updateMany).toHaveBeenCalledWith({
      where: { employeeId: id, employee: { status: 'ACTIVE' } },
      data: {
        passwordHash: expect.stringMatching(/^\$argon2id\$/) as string,
        mustChangePassword: true,
        passwordChangedAt: null,
        sessionVersion: { increment: 1 },
      },
    });
    expect(await verify(call.data.passwordHash, issued.temporaryPassword)).toBe(
      true,
    );
    expect(redisDel).toHaveBeenCalledWith(`auth:fail:${id}`);
  });
  it('returns 409 when a deactivation commits between the read and the reset write', async () => {
    prisma.account.updateMany.mockResolvedValue({ count: 0 });
    await request(app.getHttpServer())
      .post(`/internal/employees/${id}/reset-password`)
      .expect(409, { code: 'EMPLOYEE_INACTIVE' });
    expect(redisDel).not.toHaveBeenCalled();
  });
  it('rejects reset of inactive, missing and invalid targets without writes', async () => {
    current.status = 'INACTIVE';
    await request(app.getHttpServer())
      .post(`/internal/employees/${id}/reset-password`)
      .expect(409, { code: 'EMPLOYEE_INACTIVE' });
    prisma.employee.findUnique.mockResolvedValueOnce(null);
    await request(app.getHttpServer())
      .post(`/internal/employees/${id}/reset-password`)
      .expect(404, { code: 'NOT_FOUND' });
    await request(app.getHttpServer())
      .post('/internal/employees/not-a-uuid/reset-password')
      .expect(400, { code: 'VALIDATION_FAILED' });
    expect(prisma.account.updateMany).not.toHaveBeenCalled();
  });
  it('protects administrators from all mutations', async () => {
    current.account.role = 'HR_ADMIN';
    await request(app.getHttpServer())
      .patch(`/internal/employees/${id}`)
      .send({ fullName: 'Change' })
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/internal/employees/${id}`)
      .expect(403);
    await request(app.getHttpServer())
      .post(`/internal/employees/${id}/activate`)
      .expect(403);
    await request(app.getHttpServer())
      .post(`/internal/employees/${id}/reset-password`)
      .expect(403, { code: 'FORBIDDEN' });
    expect(prisma.account.update).not.toHaveBeenCalled();
    expect(prisma.employee.updateMany).not.toHaveBeenCalled();
    expect(prisma.employee.update).not.toHaveBeenCalled();
  });
  it('deactivates and activates idempotently, permits inactive edits', async () => {
    await request(app.getHttpServer())
      .delete(`/internal/employees/${id}`)
      .expect(204);
    expect(current.status).toBe('INACTIVE');
    expect(current.deactivatedAt).toBeInstanceOf(Date);
    await request(app.getHttpServer())
      .delete(`/internal/employees/${id}`)
      .expect(204);
    expect(current.account.sessionVersion).toBe(1);
    await request(app.getHttpServer())
      .patch(`/internal/employees/${id}`)
      .send({ jobTitle: 'Changed' })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/internal/employees/${id}/activate`)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/internal/employees/${id}/activate`)
      .expect(200);
    expect(current.status).toBe('ACTIVE');
    expect(current.deactivatedAt).toBeNull();
    expect(current.account.sessionVersion).toBe(2);
  });
  it('returns NOT_FOUND and maps duplicate email on create and update', async () => {
    prisma.employee.findUnique.mockResolvedValueOnce(null);
    await request(app.getHttpServer())
      .get(`/internal/employees/${id}`)
      .expect(404, { code: 'NOT_FOUND' });
    prisma.employee.create.mockRejectedValueOnce({ code: 'P2002' });
    await request(app.getHttpServer())
      .post('/internal/employees')
      .send(body)
      .expect(409, { code: 'EMAIL_TAKEN' });
    prisma.employee.update.mockRejectedValueOnce({ code: 'P2002' });
    await request(app.getHttpServer())
      .patch(`/internal/employees/${id}`)
      .send({ workEmail: 'duplicate@example.com' })
      .expect(409, { code: 'EMAIL_TAKEN' });
  });
  it('orders departments and allows ALL with pagination and a department filter', async () => {
    await request(app.getHttpServer())
      .get('/internal/departments')
      .expect(200, [department]);
    expect(prisma.department.findMany).toHaveBeenCalledWith({
      orderBy: { name: 'asc' },
      select: { id: true, code: true, name: true },
    });
    await request(app.getHttpServer())
      .get(`/internal/employees?status=ALL&departmentId=${id}&page=2&limit=5`)
      .expect(200);
    expect(prisma.employee.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { departmentId: id },
        skip: 5,
        take: 5,
      }),
    );
  });
});
