import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'pnpm --dir ../workforce-service exec tsx ../attendance-service/prisma/seed.ts',
  },
  datasource: { url: process.env.DATABASE_URL },
});
