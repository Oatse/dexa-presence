import { EmployeesService } from './modules/employees/employees.service';
import { DepartmentsController } from './modules/employees/departments.controller';
import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { requireEnv } from './common/config';
import { InternalTokenGuard } from './common/internal-token.guard';
import { logging } from './common/logging';
import { HealthController } from './modules/health.controller';
import { EmployeesController } from './modules/employees/employees.controller';
import { AuthController } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { AuthRedis } from './modules/auth/auth.redis';
import { PrismaService } from './prisma.service';

@Module({})
export class AppModule {
  static register(): DynamicModule {
    return {
      module: AppModule,
      imports: [LoggerModule.forRoot(logging)],
      controllers: [
        HealthController,
        AuthController,
        EmployeesController,
        DepartmentsController,
      ],
      providers: [
        PrismaService,
        EmployeesService,
        AuthService,
        AuthRedis,
        {
          provide: 'INTERNAL_SECRET',
          useValue: requireEnv('WORKFORCE_INTERNAL_SECRET'),
        },
        { provide: APP_GUARD, useClass: InternalTokenGuard },
      ],
    };
  }
}
