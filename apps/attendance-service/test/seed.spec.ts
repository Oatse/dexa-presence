import {
  EMPLOYEE_ID,
  HR_EMPLOYEE_ID,
  MONITORING_EMPLOYEE_IDS,
} from '../../workforce-service/prisma/fixture-ids';

jest.mock('../src/common/config', () => ({ requireEnv: () => 'synthetic' }));
jest.mock('@prisma/adapter-mariadb', () => ({ PrismaMariaDb: jest.fn() }));
jest.mock('../src/generated/prisma/client', () => ({
  PrismaClient: jest.fn(),
}));
import { PrismaClient } from '../src/generated/prisma/client';

it('seeds past demo history create-only and respects inactive dates', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2027-01-20T18:00:00Z'));
  const upsert = jest
    .fn<
      Promise<object>,
      [
        {
          create: {
            employeeId: string;
            workDate: Date;
            checkInAt: Date;
            checkOutAt: Date | null;
          };
          update: Record<string, never>;
        },
      ]
    >()
    .mockResolvedValue({});
  let finished!: () => void;
  const done = new Promise<void>((resolve) => {
    finished = resolve;
  });
  jest.mocked(PrismaClient).mockImplementation(
    () =>
      ({
        attendance: { upsert },
        $disconnect: () => {
          finished();
          return Promise.resolve();
        },
      }) as unknown as PrismaClient,
  );
  try {
    await import('../prisma/seed.js');
    await done;
    const rows = upsert.mock.calls.map(([args]) => args.create);
    expect(rows.length).toBeGreaterThan(0);
    for (const employeeId of [HR_EMPLOYEE_ID, EMPLOYEE_ID]) {
      const history = rows.filter((row) => row.employeeId === employeeId);
      expect(history).toHaveLength(24);
      expect(history.some((row) => row.checkOutAt === null)).toBe(true);
      expect(history.some((row) => row.checkOutAt !== null)).toBe(true);
      // Login accounts stay active: the inactive-fixture cutoff must not apply.
      expect(
        history.some((row) => row.workDate >= new Date('2027-01-06')),
      ).toBe(true);
    }
    for (const row of rows) {
      expect(row.workDate.getTime()).toBeGreaterThanOrEqual(
        Date.parse('2026-12-22'),
      );
      expect(row.workDate.getTime()).toBeLessThan(Date.parse('2027-01-21'));
      expect(row).not.toHaveProperty('evidences');
    }
    for (const employeeId of MONITORING_EMPLOYEE_IDS.slice(24)) {
      const history = rows.filter((row) => row.employeeId === employeeId);
      expect(history.length).toBeGreaterThan(0);
      for (const row of history) {
        expect(row.checkInAt.getTime()).toBeLessThan(
          Date.parse('2027-01-05T17:00:00Z'),
        );
        if (row.checkOutAt)
          expect(row.checkOutAt.getTime()).toBeLessThan(
            Date.parse('2027-01-05T17:00:00Z'),
          );
      }
    }
    expect(
      rows.some(
        (row) =>
          ![
            ...MONITORING_EMPLOYEE_IDS.slice(1),
            HR_EMPLOYEE_ID,
            EMPLOYEE_ID,
          ].includes(row.employeeId),
      ),
    ).toBe(false);
    expect(
      upsert.mock.calls.every(
        ([args]) => Object.keys(args.update).length === 0,
      ),
    ).toBe(true);
  } finally {
    jest.useRealTimers();
  }
});
