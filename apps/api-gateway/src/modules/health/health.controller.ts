import { Controller, Get, Req, SetMetadata } from '@nestjs/common';
import {
  HealthCheck,
  HealthCheckService,
  HealthIndicatorService,
} from '@nestjs/terminus';
import type { Request } from 'express';
import { InternalClient } from '../../clients/internal.client';
import { RedisHealth } from './redis.provider';

@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indicators: HealthIndicatorService,
    private readonly client: InternalClient,
    private readonly redis: RedisHealth,
  ) {}

  @Get()
  @SetMetadata('auth:public', true)
  @HealthCheck()
  check(@Req() req: Request & { id: string }) {
    return this.health.check([
      () => this.checkDependency('redis', () => this.redis.ping()),
      () =>
        this.checkDependency('workforce', () =>
          this.client.health('workforce', req.id),
        ),
      () =>
        this.checkDependency('attendance', () =>
          this.client.health('attendance', req.id),
        ),
    ]);
  }

  private async checkDependency(name: string, check: () => Promise<unknown>) {
    const indicator = this.indicators.check(name);
    try {
      await check();
      return indicator.up();
    } catch {
      return indicator.down();
    }
  }
}
