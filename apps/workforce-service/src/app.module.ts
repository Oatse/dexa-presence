import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { requireEnv } from './common/config';
import { InternalTokenGuard } from './common/internal-token.guard';
import { logging } from './common/logging';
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
        {
          provide: 'INTERNAL_SECRET',
          useValue: requireEnv('WORKFORCE_INTERNAL_SECRET'),
        },
        { provide: APP_GUARD, useClass: InternalTokenGuard },
      ],
    };
  }
}
