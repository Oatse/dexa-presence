import { STATUS_CODES } from 'node:http';
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import type { Request, Response } from 'express';

@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const context = host.switchToHttp();
    const req = context.getRequest<Request>();
    const res = context.getResponse<Response>();
    // Unexpected errors leave only a generic 500 for the client, so keep the cause in the log.
    if (!(error instanceof HttpException))
      req.log.error({ err: error }, 'Unhandled error');
    const status = error instanceof HttpException ? error.getStatus() : 500;
    const body =
      error instanceof HttpException ? error.getResponse() : undefined;
    if (
      status === 503 &&
      typeof body === 'object' &&
      'status' in body &&
      body.status === 'error' &&
      'details' in body
    ) {
      res.status(status).json(body);
      return;
    }
    const title = STATUS_CODES[status] ?? 'Internal Server Error';
    const code =
      status === 504
        ? 'UPSTREAM_TIMEOUT'
        : status === 503
          ? 'UPSTREAM_UNAVAILABLE'
          : status === 404
            ? 'NOT_FOUND'
            : status >= 500
              ? 'INTERNAL_ERROR'
              : title.toUpperCase().replaceAll(' ', '_');
    res.status(status).type('application/problem+json').json({
      type: 'about:blank',
      title,
      status,
      detail: title,
      code,
      requestId: req.id,
    });
  }
}
