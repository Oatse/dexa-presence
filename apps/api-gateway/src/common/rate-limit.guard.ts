import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { RedisHealth } from '../modules/health/redis.provider';

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly redis: RedisHealth,
    private readonly reflector: Reflector,
  ) {}

  private async check(req: Request, bucket: string, limit: number) {
    let hit: { count: number; ttl: number };
    try {
      hit = await this.redis.hit(`rl:${bucket}:${req.ip}`);
    } catch {
      if (bucket === 'login') throw new ServiceUnavailableException();
      req.log.warn('Global request limit unavailable');
      return;
    }
    if (hit.count > limit)
      throw new HttpException(
        { code: 'RATE_LIMITED', retryAfter: Math.max(1, hit.ttl) },
        429,
      );
  }

  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request>();
    await this.check(req, 'global', 300);
    if (this.reflector.get<boolean>('auth:login', context.getHandler()))
      await this.check(req, 'login', 10);
    return true;
  }
}
