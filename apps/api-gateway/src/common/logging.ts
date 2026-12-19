import { randomUUID } from 'node:crypto';
import type { Params } from 'nestjs-pino';

export const logging: Params = {
  pinoHttp: {
    genReqId(_req, res) {
      const id = randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    redact: [
      'req.headers.cookie',
      'req.headers["x-csrf-token"]',
      'req.headers.authorization',
      'req.headers["x-attendance-location"]',
      'req.headers["x-internal-token"]',
      'res.headers["set-cookie"]',
      'req.body',
      'res.body',
    ],
  },
};
