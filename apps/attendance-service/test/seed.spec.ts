import { MONITORING_EMPLOYEE_IDS } from '../../workforce-service/prisma/fixture-ids';

jest.mock('../src/common/config', () => ({ requireEnv: () => 'synthetic' }));
jest.mock('@prisma/adapter-mariadb', () => ({ PrismaMariaDb: jest.fn() }));
jest.mock('../src/generated/prisma/client', () => ({
  PrismaClient: jest.fn(),
}));
import { PrismaClient } from '../src/generated/prisma/client';

it('seeds inactive attendance only before deactivation', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2027-01-20T18:00:00Z'));
  const upsert = jest
    .fn<
      Promise<object>,
      [
        {
          create: {
            employeeId: string;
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
        (row) => !MONITORING_EMPLOYEE_IDS.slice(1).includes(row.employeeId),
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
