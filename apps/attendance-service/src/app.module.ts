import {
  DynamicModule,
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { raw } from 'express';
import { LoggerModule } from 'nestjs-pino';
import { requireEnv } from './common/config';
import { InternalTokenGuard } from './common/internal-token.guard';
import { logging } from './common/logging';
import { AttendanceController } from './modules/attendance/attendance.controller';
import {
  AttendanceService,
  CLOCK,
} from './modules/attendance/attendance.service';
import { HealthController } from './modules/health.controller';
import { LocalPhotoStore } from './modules/storage/local-photo.store';
import { PrismaService } from './prisma.service';

// Must match the Gateway upload limit in apps/api-gateway/src/modules/attendance/attendance.controller.ts.
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

@Module({})
export class AppModule implements NestModule {
  static register(): DynamicModule {
    return {
      module: AppModule,
      imports: [LoggerModule.forRoot(logging)],
      controllers: [HealthController, AttendanceController],
      providers: [
        PrismaService,
        AttendanceService,
        LocalPhotoStore,
        { provide: CLOCK, useValue: () => new Date() },
        {
          provide: 'INTERNAL_SECRET',
          useValue: requireEnv('ATTENDANCE_INTERNAL_SECRET'),
        },
        { provide: APP_GUARD, useClass: InternalTokenGuard },
      ],
    };
  }

  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(raw({ type: 'image/jpeg', limit: MAX_PHOTO_BYTES }))
      .forRoutes({
        path: 'internal/attendances/check-in',
        method: RequestMethod.POST,
      });
  }
}
