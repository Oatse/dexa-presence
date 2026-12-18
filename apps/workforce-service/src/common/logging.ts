import { randomUUID } from 'node:crypto';
import type { Params } from 'nestjs-pino';

export const logging: Params = {
  pinoHttp: {
    genReqId(req, res) {
      const id =
        typeof req.headers['x-request-id'] === 'string' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          req.headers['x-request-id'],
        )
          ? req.headers['x-request-id']
          : randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    redact: [
      'req.headers.cookie',
      'req.headers["x-csrf-token"]',
      'req.headers.authorization',
      'req.headers["x-internal-token"]',
      'res.headers["set-cookie"]',
      'req.body',
      'res.body',
    ],
  },
};
