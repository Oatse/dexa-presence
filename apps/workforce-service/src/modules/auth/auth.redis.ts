import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { requireEnv } from '../../common/config';

@Injectable()
export class AuthRedis implements OnModuleDestroy {
  readonly client = new Redis(requireEnv('REDIS_URL'), {
    connectTimeout: 3000,
    commandTimeout: 3000,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 0,
    retryStrategy: () => 1000,
  });

  constructor() {
    this.client.on('error', () => undefined);
  }

  onModuleDestroy() {
    this.client.disconnect();
  }
}
