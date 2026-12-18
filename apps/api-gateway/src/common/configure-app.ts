import {
  HttpException,
  INestApplication,
  RequestMethod,
  ValidationPipe,
} from '@nestjs/common';
import type { Application, RequestHandler } from 'express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { ProblemFilter } from './problem.filter';

export function configureApp(app: INestApplication) {
  const security = helmet();
  // Swagger assets must remain loadable on the local HTTP gateway.
  const docsSecurity = helmet({
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
  });
  app.use(((req, res, next) =>
    (req.path === '/docs' || req.path.startsWith('/docs/')
      ? docsSecurity
      : security)(req, res, next)) satisfies RequestHandler);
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
  if (process.env.DOCS_ENABLED !== 'false') {
    const config = new DocumentBuilder()
      .setTitle('Dexa Presence API')
      .setVersion('1')
      .addCookieAuth(
        'dp_session',
        { type: 'apiKey', in: 'cookie' },
        'dp_session',
      )
      .build();
    SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
  }
}
