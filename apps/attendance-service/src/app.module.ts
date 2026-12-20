import { RecordsController } from './modules/attendance/records.controller';
import { RecordsService } from './modules/attendance/records.service';
import { HistoryController } from './modules/attendance/history.controller';
import { HistoryService } from './modules/attendance/history.service';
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
import { photoRetentionDays, requireEnv } from './common/config';
import {
  PHOTO_RETENTION_DAYS,
  PhotoRetentionService,
} from './modules/attendance/photo-retention.service';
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
      controllers: [
        HealthController,
        AttendanceController,
        HistoryController,
        RecordsController,
      ],
      providers: [
        PrismaService,
        AttendanceService,
        HistoryService,
        RecordsService,
        LocalPhotoStore,
        PhotoRetentionService,
        { provide: PHOTO_RETENTION_DAYS, useValue: photoRetentionDays() },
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
      .forRoutes(
        ...['check-in', 'check-out'].map((action) => ({
          path: `internal/attendances/${action}`,
          method: RequestMethod.POST,
        })),
      );
  }
}
