import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { requireEnv } from './common/config';
import { InternalTokenGuard } from './common/internal-token.guard';
import { logging } from './common/logging';
import {
  AttendanceService,
  CLOCK,
} from './modules/attendance/attendance.service';
import { HealthController } from './modules/health.controller';
import { PrismaService } from './prisma.service';

@Module({})
export class AppModule {
  static register(): DynamicModule {
    return {
      module: AppModule,
      imports: [LoggerModule.forRoot(logging)],
      controllers: [HealthController],
      providers: [
        PrismaService,
        AttendanceService,
        { provide: CLOCK, useValue: () => new Date() },
        {
          provide: 'INTERNAL_SECRET',
          useValue: requireEnv('ATTENDANCE_INTERNAL_SECRET'),
        },
        { provide: APP_GUARD, useClass: InternalTokenGuard },
      ],
    };
  }
}
