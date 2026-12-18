import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule.register(), {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));

  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3002);
}

void bootstrap();
