import { MONITORING_EMPLOYEE_IDS } from '../../workforce-service/prisma/fixture-ids';

jest.mock('../src/common/config', () => ({ requireEnv: () => 'synthetic' }));
jest.mock('@prisma/adapter-mariadb', () => ({ PrismaMariaDb: jest.fn() }));
jest.mock('@node-rs/argon2', () => ({
  Algorithm: { Argon2id: 2 },
  hash: jest.fn().mockResolvedValue('synthetic-hash'),
}));
jest.mock('../src/generated/prisma/client', () => ({
  PrismaClient: jest.fn(),
}));
import { PrismaClient } from '../src/generated/prisma/client';

it('deactivates monitoring fixtures at WIB midnight fifteen days ago', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2027-01-20T18:00:00Z'));
  const upsert = jest
    .fn<
      Promise<object>,
      [
        {
          create: { id: string; status: string; deactivatedAt?: Date | null };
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
        department: { upsert: jest.fn().mockResolvedValue({}) },
        $transaction: async (action: (tx: object) => Promise<void>) =>
          action({
            employee: { upsert },
            account: { upsert: jest.fn().mockResolvedValue({}) },
          }),
        $disconnect: () => {
          finished();
          return Promise.resolve();
        },
      }) as unknown as PrismaClient,
  );
  try {
    await import('../prisma/seed.js');
    await done;
    const fixtures = upsert.mock.calls
      .map(([args]) => args.create)
      .filter((row: { id: string }) =>
        MONITORING_EMPLOYEE_IDS.includes(row.id),
      );
    expect(fixtures).toHaveLength(29);
    for (const row of fixtures) {
      expect(row.deactivatedAt).toEqual(
        row.status === 'INACTIVE' ? new Date('2027-01-05T17:00:00Z') : null,
      );
    }
    expect(
      upsert.mock.calls.every(
        ([args]) => Object.keys(args.update).length === 0,
      ),
    ).toBe(true);
  } finally {
    jest.useRealTimers();
  }
});
