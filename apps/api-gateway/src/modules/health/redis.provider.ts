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

  async ping() {
    if ((await this.redis.ping()) !== 'PONG')
      throw new Error('Redis unavailable');
  }

  onModuleDestroy() {
    this.redis.disconnect();
  }
}
