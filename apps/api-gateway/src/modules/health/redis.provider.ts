import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { GATEWAY_CONFIG, GatewayConfig } from '../../common/config';

@Injectable()
export class RedisHealth implements OnModuleDestroy {
  private readonly redis: Redis;

  constructor(@Inject(GATEWAY_CONFIG) config: GatewayConfig) {
    this.redis = new Redis(config.redisUrl, {
      connectTimeout: config.timeout,
      commandTimeout: config.timeout,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 0,
      retryStrategy: () => 1000,
    });
    this.redis.on('error', () => undefined);
  }

  async hit(key: string): Promise<{ count: number; ttl: number }> {
    const result = (await this.redis.eval(
      `local n = redis.call('INCR', KEYS[1])
       if n == 1 then redis.call('EXPIRE', KEYS[1], 60) end
       return {n, redis.call('TTL', KEYS[1])}`,
      1,
      key,
    )) as [number, number];
    return { count: result[0], ttl: result[1] };
  }

  async ping() {
    if ((await this.redis.ping()) !== 'PONG')
      throw new Error('Redis unavailable');
  }

  onModuleDestroy() {
    this.redis.disconnect();
  }
}
