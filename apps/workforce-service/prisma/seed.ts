import { Algorithm, hash } from '@node-rs/argon2';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { requireEnv } from '../src/common/config';
import { PrismaClient } from '../src/generated/prisma/client';
import {
  EMPLOYEE_ACCOUNT_ID,
  EMPLOYEE_ID,
  HR_ACCOUNT_ID,
  HR_DEPARTMENT_ID,
  HR_EMPLOYEE_ID,
} from './fixture-ids';

async function main() {
  const hrPassword = requireEnv('SEED_HR_PASSWORD');
  const employeePassword = requireEnv('SEED_EMPLOYEE_PASSWORD');
  const prisma = new PrismaClient({
    adapter: new PrismaMariaDb(requireEnv('DATABASE_URL')),
  });
  try {
    await prisma.department.upsert({
      where: { id: HR_DEPARTMENT_ID },
      create: {
        id: HR_DEPARTMENT_ID,
        code: 'HR',
        name: 'Sumber Daya Manusia',
      },
      update: {},
    });
    for (const fixture of [
      {
        id: HR_EMPLOYEE_ID,
        accountId: HR_ACCOUNT_ID,
        fullName: 'Rina Hartati',
        workEmail: 'hr@example.com',
        jobTitle: 'HR Manager',
        role: 'HR_ADMIN' as const,
        password: hrPassword,
      },
      {
        id: EMPLOYEE_ID,
        accountId: EMPLOYEE_ACCOUNT_ID,
        fullName: 'Budi Santoso',
        workEmail: 'budi@example.com',
        jobTitle: 'Staf Operasional',
        role: 'EMPLOYEE' as const,
        password: employeePassword,
      },
    ]) {
      const passwordHash = await hash(fixture.password, {
        algorithm: Algorithm.Argon2id,
      });
      await prisma.$transaction(async (tx) => {
        await tx.employee.upsert({
          where: { id: fixture.id },
          create: {
            id: fixture.id,
            fullName: fixture.fullName,
            workEmail: fixture.workEmail.trim().toLowerCase(),
            jobTitle: fixture.jobTitle,
            departmentId: HR_DEPARTMENT_ID,
            joinDate: new Date('2026-01-05T00:00:00.000Z'),
            status: 'ACTIVE',
          },
          update: {},
        });
        await tx.account.upsert({
          where: { employeeId: fixture.id },
          create: {
            id: fixture.accountId,
            employeeId: fixture.id,
            passwordHash,
            role: fixture.role,
            mustChangePassword: false,
          },
          update: {},
        });
      });
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('Workforce seed failed', error);
  process.exitCode = 1;
});
