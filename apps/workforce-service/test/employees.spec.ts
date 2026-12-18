import { EmployeesService } from '../src/modules/employees/employees.service';
import 'reflect-metadata';
import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { EmployeesController } from '../src/modules/employees/employees.controller';
import { PrismaService } from '../src/prisma.service';

const count = jest.fn();
const findMany = jest.fn();

describe('eligible employee roster', () => {
  let app: INestApplication<Server>;
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [EmployeesController],
      providers: [
        { provide: EmployeesService, useValue: {} },
        {
          provide: PrismaService,
          useValue: {
            employee: { count, findMany },
            $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
          },
        },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<Server>>({
      logger: false,
    });
    await app.init();
  });
  afterAll(() => app.close());
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.setSystemTime(new Date('2026-12-17T17:30:00.000Z'));
    count.mockReset().mockResolvedValue(12);
    findMany.mockReset().mockResolvedValue([
      {
        id: 'synthetic-id',
        employeeNumber: 100001,
        fullName: 'Synthetic Employee',
        department: { name: 'Synthetic Department' },
      },
    ]);
  });
  afterEach(() => jest.useRealTimers());

  it('filters ACTIVE employees joined by the server WIB date, orders by unique employee number and paginates', async () => {
    await request(app.getHttpServer())
      .get('/internal/employees/eligible?page=2&limit=5')
      .expect(200, {
        data: [
          {
            employeeId: 'synthetic-id',
            nik: 'EMP-100001',
            fullName: 'Synthetic Employee',
            department: 'Synthetic Department',
          },
        ],
        meta: { page: 2, limit: 5, total: 12, totalPages: 3 },
      });
    const where = {
      status: 'ACTIVE',
      joinDate: { lte: new Date('2026-12-18T00:00:00.000Z') },
    };
    expect(count).toHaveBeenCalledWith({ where });
    expect(findMany).toHaveBeenCalledWith({
      where,
      orderBy: { employeeNumber: 'asc' },
      skip: 5,
      take: 5,
      include: { department: true },
    });
  });

  it('applies directory name/email/NIK and department filters before pagination', async () => {
    const departmentId = '00000000-0000-4000-8000-000000000010';
    await request(app.getHttpServer())
      .get(`/internal/employees/eligible?q=EMP-42&departmentId=${departmentId}`)
      .expect(200);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          departmentId,
          OR: [
            { fullName: { contains: 'EMP-42' } },
            { workEmail: { contains: 'EMP-42' } },
            { employeeNumber: 42 },
          ],
        }) as unknown,
      }),
    );
    for (const query of [
      'q=a&q=b',
      'q=' + 'x'.repeat(101),
      'departmentId=bad',
      'extra=bad',
    ])
      await request(app.getHttpServer())
        .get(`/internal/employees/eligible?${query}`)
        .expect(400);
  });

  it('looks up ids without restricting employment status and returns current batch identities', async () => {
    findMany.mockResolvedValueOnce([{ id: 'inactive-id' }]);
    await request(app.getHttpServer())
      .get('/internal/employees/ids?q=Synthetic')
      .expect(200, ['inactive-id']);
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            { fullName: { contains: 'Synthetic' } },
            { workEmail: { contains: 'Synthetic' } },
          ],
        },
        take: 1001,
      }),
    );
    const id = '00000000-0000-4000-8000-000000000010';
    findMany.mockResolvedValueOnce([
      {
        id,
        employeeNumber: 42,
        fullName: 'Current name',
        department: { name: 'Current department' },
        status: 'INACTIVE',
      },
    ]);
    await request(app.getHttpServer())
      .post('/internal/employees/batch')
      .send({ ids: [id] })
      .expect(200, [
        {
          employeeId: id,
          nik: 'EMP-000042',
          fullName: 'Current name',
          department: 'Current department',
          status: 'INACTIVE',
        },
      ]);
    for (const body of [
      { ids: Array(101).fill(id) },
      { ids: ['bad'] },
      { ids: [id], role: 'HR_ADMIN' },
      {},
    ])
      await request(app.getHttpServer())
        .post('/internal/employees/batch')
        .send(body)
        .expect(400);
    findMany.mockResolvedValueOnce(
      Array.from({ length: 1001 }, () => ({ id })),
    );
    await request(app.getHttpServer())
      .get('/internal/employees/ids')
      .expect(400);
  });

  it('defaults to ten per page and pads the NIK', async () => {
    findMany.mockResolvedValueOnce([
      {
        id: 'synthetic-id',
        employeeNumber: 2,
        fullName: 'Synthetic Employee',
        department: { name: 'Synthetic Department' },
      },
    ]);
    const response = await request(app.getHttpServer())
      .get('/internal/employees/eligible')
      .expect(200);
    expect(response.body).toMatchObject({
      data: [{ nik: 'EMP-000002' }],
      meta: { page: 1, limit: 10, total: 12, totalPages: 2 },
    });
  });

  it.each([
    'limit=0',
    'limit=101',
    'limit=1.5',
    'limit=no',
    'page=0',
    'page=-1',
    'page=1.5',
    'page=9007199254740992',
    'page=9007199254740991&limit=100',
    'page=',
    'limit=',
  ])('rejects %s', async (query) => {
    await request(app.getHttpServer())
      .get(`/internal/employees/eligible?${query}`)
      .expect(400, { code: 'VALIDATION_FAILED' });
    expect(findMany).not.toHaveBeenCalled();
  });

  it('returns empty pagination metadata and accepts the maximum limit', async () => {
    count.mockResolvedValueOnce(0);
    findMany.mockResolvedValueOnce([]);
    await request(app.getHttpServer())
      .get('/internal/employees/eligible?limit=100')
      .expect(200, {
        data: [],
        meta: { page: 1, limit: 100, total: 0, totalPages: 0 },
      });
  });
});
