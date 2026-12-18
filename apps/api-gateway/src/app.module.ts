import { RecordsController } from './modules/attendance/records.controller';
import { EmployeesController } from './modules/employees/employees.controller';
import { HistoryController } from './modules/attendance/history.controller';
import { HttpModule } from '@nestjs/axios';
import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { MonitoringController } from './modules/monitoring/monitoring.controller';
import { AttendanceController } from './modules/attendance/attendance.controller';
import { AuthController } from './modules/auth/auth.controller';
import { SessionGuard } from './common/session.guard';
import { RateLimitGuard } from './common/rate-limit.guard';
import { TerminusModule } from '@nestjs/terminus';
import { LoggerModule } from 'nestjs-pino';
import { InternalClient } from './clients/internal.client';
import { GATEWAY_CONFIG, gatewayConfig } from './common/config';
import { logging } from './common/logging';
import { HealthController } from './modules/health/health.controller';
import { RedisHealth } from './modules/health/redis.provider';

@Module({})
export class AppModule {
  static register(): DynamicModule {
    const config = gatewayConfig();
    return {
      module: AppModule,
      imports: [
        HttpModule.register({ timeout: config.timeout }),
        TerminusModule.forRoot({ logger: false }),
        LoggerModule.forRoot(logging),
      ],
      controllers: [
        HealthController,
        AuthController,
        AttendanceController,
        HistoryController,
        RecordsController,
        MonitoringController,
        EmployeesController,
      ],
      providers: [
        { provide: GATEWAY_CONFIG, useValue: config },
        InternalClient,
        RedisHealth,
        { provide: APP_GUARD, useClass: RateLimitGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
      exports: [InternalClient],
    };
  }
}
