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
  INACTIVE_DAYS_AGO,
  MONITORING_EMPLOYEE_IDS,
  MONITORING_DEPARTMENT_IDS,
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
    const departments = [
      'Sumber Daya Manusia',
      'Teknologi Informasi',
      'Keuangan',
      'Operasional',
      'Pemasaran',
      'Layanan Pelanggan',
      'Riset Produk',
      'Logistik',
    ];
    for (const [index, name] of departments.entries()) {
      const id = MONITORING_DEPARTMENT_IDS[index]!;
      await prisma.department.upsert({
        where: { id },
        update: {},
        create: { id, code: index === 0 ? 'HR' : `DEMO-${index}`, name },
      });
    }
    const names = [
      'Ayu Prameswari',
      'Dimas Saputra',
      'Citra Lestari',
      'Fajar Nugroho',
      'Nadia Permatasari',
      'Rizky Maulana',
      'Sari Wulandari',
      'Arif Setiawan',
      'Dewi Anggraini',
      'Gilang Pratama',
      'Intan Maharani',
      'Joko Purnomo',
      'Kartika Salsabila',
      'Lukman Hakim',
      'Maya Kusuma',
      'Naufal Ramadhan',
      'Olivia Safitri',
      'Putra Wijaya',
      'Ratna Pertiwi',
      'Surya Kurniawan',
      'Tiara Anindita',
      'Umar Firmansyah',
      'Vina Amelia',
      'Wahyu Hidayat',
      'Yuni Rahmawati',
      'Zaki Darmawan',
      'Anisa Melati',
      'Bayu Wicaksono',
      'Cahya Larasati',
    ];
    const passwordHash = await hash(employeePassword, {
      algorithm: Algorithm.Argon2id,
    });
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
    }).format(new Date());
    const deactivatedAt = new Date(
      Date.parse(`${today}T00:00:00+07:00`) - INACTIVE_DAYS_AGO * 86400000,
    );
    for (const [index, id] of MONITORING_EMPLOYEE_IDS.entries()) {
      await prisma.$transaction(async (tx) => {
        await tx.employee.upsert({
          where: { id },
          update: {},
          create: {
            id,
            fullName: names[index]!,
            workEmail: `demo-${index + 1}@example.com`,
            jobTitle: 'Staf Demo',
            departmentId: MONITORING_DEPARTMENT_IDS[index % 8]!,
            joinDate: new Date('2026-01-05T00:00:00.000Z'),
            status: index < 24 ? 'ACTIVE' : 'INACTIVE',
            deactivatedAt: index < 24 ? null : deactivatedAt,
          },
        });
        await tx.account.upsert({
          where: { employeeId: id },
          update: {},
          create: {
            id: `22000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
            employeeId: id,
            passwordHash,
            role: 'EMPLOYEE',
            mustChangePassword: index === 0,
          },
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
