import { HttpModule } from '@nestjs/axios';
import { DynamicModule, Module } from '@nestjs/common';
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
      controllers: [HealthController],
      providers: [
        { provide: GATEWAY_CONFIG, useValue: config },
        InternalClient,
        RedisHealth,
      ],
      exports: [InternalClient],
    };
  }
}
