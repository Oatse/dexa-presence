import {
  HttpException,
  INestApplication,
  RequestMethod,
  ValidationPipe,
} from '@nestjs/common';
import type { Application } from 'express';
import helmet from 'helmet';
import { ProblemFilter } from './problem.filter';

export function configureApp(app: INestApplication) {
  app.use(helmet());
  // shortcut: direct loopback Gateway calls can spoof X-Forwarded-For; re-check proxy trust for live deployment.
  (app.getHttpAdapter().getInstance() as Application).set('trust proxy', 1);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: () =>
        new HttpException({ code: 'VALIDATION_FAILED' }, 400),
    }),
  );
  app.setGlobalPrefix('api/v1', {
    exclude: [{ path: 'health', method: RequestMethod.GET }],
  });
  app.useGlobalFilters(new ProblemFilter());
}
