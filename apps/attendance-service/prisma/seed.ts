import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { requireEnv } from '../src/common/config';
import { PrismaClient } from '../src/generated/prisma/client';
import { workDate } from '../src/modules/attendance/attendance.rules';
import {
  EMPLOYEE_ID,
  HR_EMPLOYEE_ID,
  INACTIVE_DAYS_AGO,
  MONITORING_EMPLOYEE_IDS,
} from '../../workforce-service/prisma/fixture-ids';

async function main() {
  const prisma = new PrismaClient({
    adapter: new PrismaMariaDb(requireEnv('DATABASE_URL')),
  });
  const today = Date.parse(workDate(new Date()));
  try {
    const employeeIds = [
      ...MONITORING_EMPLOYEE_IDS,
      HR_EMPLOYEE_ID,
      EMPLOYEE_ID,
    ];
    for (const [index, employeeId] of employeeIds.entries()) {
      // The first-login fixture has never submitted attendance.
      if (index === 0) continue;
      for (let daysAgo = 1; daysAgo <= 30; daysAgo++) {
        // Inactive fixtures were deactivated at the start of that WIB date.
        if (
          index >= 24 &&
          index < MONITORING_EMPLOYEE_IDS.length &&
          daysAgo <= INACTIVE_DAYS_AGO
        )
          continue;
        if ((index + daysAgo) % 5 === 0) continue;
        const date = new Date(today - daysAgo * 86400000)
          .toISOString()
          .slice(0, 10);
        // Fixed pattern: 07:30–09:30 and 16:00–18:30 WIB, represented as UTC.
        const midnight = Date.parse(date);
        const checkInAt = new Date(
          midnight + (30 + ((index * 17 + daysAgo * 7) % 121)) * 60000,
        );
        const checkOutAt =
          (index + daysAgo) % 7 === 0
            ? null
            : new Date(
                midnight + (540 + ((index * 13 + daysAgo * 11) % 151)) * 60000,
              );
        await prisma.attendance.upsert({
          where: {
            employeeId_workDate: { employeeId, workDate: new Date(date) },
          },
          update: {},
          create: {
            employeeId,
            workDate: new Date(date),
            checkInAt,
            checkOutAt,
          },
        });
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('Attendance seed failed', error);
  process.exitCode = 1;
});
