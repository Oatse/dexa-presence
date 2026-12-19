import { randomUUID } from 'node:crypto';
import type { Params } from 'nestjs-pino';
import { isUUID } from './uuid';

export const logging: Params = {
  pinoHttp: {
    genReqId(req, res) {
      const id =
        typeof req.headers['x-request-id'] === 'string' &&
        isUUID(req.headers['x-request-id'])
          ? req.headers['x-request-id']
          : randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    redact: [
      'req.headers.cookie',
      'req.headers.authorization',
      'req.headers["x-attendance-location"]',
      'req.headers["x-internal-token"]',
      'res.headers["set-cookie"]',
    ],
  },
};
