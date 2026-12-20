import { STATUS_CODES } from 'node:http';
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { attendanceProblems } from '../clients/internal.client';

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
    const fallbackCode =
      status === 504
        ? 'UPSTREAM_TIMEOUT'
        : status === 503
          ? 'UPSTREAM_UNAVAILABLE'
          : status === 404
            ? 'NOT_FOUND'
            : status >= 500
              ? 'INTERNAL_ERROR'
              : title.toUpperCase().replaceAll(' ', '_');
    const allowed = [
      'INVALID_CREDENTIALS',
      'UNAUTHENTICATED',
      'PASSWORD_CHANGE_REQUIRED',
      'CSRF_REJECTED',
      'FORBIDDEN',
      'RATE_LIMITED',
      'VALIDATION_FAILED',
      'WEAK_PASSWORD',
      'EMAIL_TAKEN',
      'EMPLOYEE_INACTIVE',
      'FILE_TOO_LARGE',
      'NOT_YET_JOINED',
      ...Object.values(attendanceProblems).flat(),
    ];
    const code =
      body &&
      typeof body === 'object' &&
      'code' in body &&
      typeof body.code === 'string' &&
      allowed.includes(body.code)
        ? body.code
        : fallbackCode;
    if (
      status === 429 &&
      body &&
      typeof body === 'object' &&
      'retryAfter' in body &&
      typeof body.retryAfter === 'number'
    )
      res.setHeader('Retry-After', String(body.retryAfter));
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
