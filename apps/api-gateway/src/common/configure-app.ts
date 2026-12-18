import { INestApplication, RequestMethod } from '@nestjs/common';
import helmet from 'helmet';
import { ProblemFilter } from './problem.filter';

export function configureApp(app: INestApplication) {
  app.use(helmet());
  app.setGlobalPrefix('api/v1', {
    exclude: [{ path: 'health', method: RequestMethod.GET }],
  });
  app.useGlobalFilters(new ProblemFilter());
}
