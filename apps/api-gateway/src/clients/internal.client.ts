import {
  request as httpRequest,
  type IncomingMessage,
  type RequestOptions,
} from 'node:http';
import { request as httpsRequest } from 'node:https';
import { HttpService } from '@nestjs/axios';
import {
  GatewayTimeoutException,
  HttpException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { type AxiosRequestConfig, isAxiosError } from 'axios';
import { firstValueFrom } from 'rxjs';
import { GATEWAY_CONFIG, GatewayConfig } from '../common/config';

// Attendance problems the browser may see; anything else becomes a generic upstream error.
export const attendanceProblems: Record<number, string[]> = {
  400: ['VALIDATION_FAILED', 'LOCATION_REQUIRED'],
  404: ['NOT_FOUND'],
  409: [
    'ALREADY_CHECKED_IN',
    'NOT_CHECKED_IN',
    'ALREADY_CHECKED_OUT',
    'IDEMPOTENCY_CONFLICT',
  ],
  413: ['IMAGE_TOO_LARGE'],
  415: ['UNSUPPORTED_IMAGE'],
};

@Injectable()
export class InternalClient {
  constructor(
    private readonly http: HttpService,
    @Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig,
  ) {}

  auth<T>(
    action: 'login' | 'resolve' | 'logout' | 'password',
    body: object,
    requestId: string,
  ): Promise<T> {
    return this.call<T>(
      'workforce',
      { method: 'POST', url: `/internal/auth/${action}`, data: body },
      requestId,
      (status, data, code) => {
        if (status === 429 && code === 'RATE_LIMITED') {
          const retry =
            data && typeof data === 'object' && 'retryAfter' in data
              ? data.retryAfter
              : undefined;
          return new HttpException(
            {
              code,
              retryAfter:
                typeof retry === 'number' && Number.isFinite(retry)
                  ? Math.max(1, Math.ceil(retry))
                  : 60,
            },
            429,
          );
        }
        if (
          status === 401 &&
          ['INVALID_CREDENTIALS', 'UNAUTHENTICATED'].includes(code)
        )
          return new HttpException(
            { code: action === 'resolve' ? 'UNAUTHENTICATED' : code },
            401,
          );
        if (
          status === 400 &&
          ['VALIDATION_FAILED', 'WEAK_PASSWORD'].includes(code)
        )
          return new HttpException({ code }, 400);
      },
    );
  }

  /** The actor comes from the resolved session; callers never pass browser input here. */
  attendance<T>(
    request: {
      method: 'GET' | 'POST';
      path: string;
      data?: Buffer | { employeeIds?: string[] };
      responseType?: 'arraybuffer';
      headers?: Record<string, string>;
    },
    actorId: string,
    requestId: string,
  ): Promise<T> {
    return this.call<T>(
      'attendance',
      {
        method: request.method,
        url: `/internal/attendances${request.path}`,
        data: request.data,
        responseType: request.responseType,
        headers: { ...request.headers, 'X-Actor-Employee-Id': actorId },
      },
      requestId,
      (status, _data, code) => {
        if (status && attendanceProblems[status]?.includes(code))
          return new HttpException({ code }, status);
      },
    );
  }

  workforce<T>(
    request: {
      method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
      path: string;
      data?: unknown;
      params?: Record<string, unknown>;
    },
    requestId: string,
  ): Promise<T> {
    return this.call<T>(
      'workforce',
      {
        method: request.method,
        url: `/internal${request.path}`,
        data: request.data,
        params: request.params,
      },
      requestId,
      (status, _data, code) => {
        const allowed: Record<number, string[]> = {
          400: ['VALIDATION_FAILED'],
          403: ['FORBIDDEN'],
          404: ['NOT_FOUND'],
          409: ['EMAIL_TAKEN', 'EMPLOYEE_INACTIVE'],
        };
        if (status && allowed[status]?.includes(code))
          return new HttpException({ code }, status);
      },
    );
  }

  eligible<T>(
    page: string,
    limit: string,
    requestId: string,
    filters: Record<string, string> = {},
  ): Promise<T> {
    return this.call<T>(
      'workforce',
      {
        method: 'GET',
        url: '/internal/employees/eligible',
        params: { page, limit, ...filters },
      },
      requestId,
      (status, _data, code) => {
        if (status === 400 && code === 'VALIDATION_FAILED')
          return new HttpException({ code }, 400);
      },
    );
  }

  private async call<T>(
    service: 'workforce' | 'attendance',
    request: AxiosRequestConfig,
    requestId: string,
    upstreamError: (
      status: number | undefined,
      data: unknown,
      code: string,
    ) => HttpException | undefined,
  ): Promise<T> {
    const target = this.config[service];
    let connected = false;
    try {
      const response = await firstValueFrom(
        this.http.request<T>({
          ...request,
          url: `${target.url.replace(/\/$/, '')}${request.url}`,
          timeout: this.config.timeout,
          signal: AbortSignal.timeout(this.config.timeout),
          headers: {
            ...request.headers,
            'X-Internal-Token': target.secret,
            'X-Request-Id': requestId,
          },
          maxRedirects: 0,
          transport: {
            request: (
              options: RequestOptions,
              callback: (res: IncomingMessage) => void,
            ) => {
              const request = (
                options.protocol === 'https:' ? httpsRequest : httpRequest
              )(options, callback);
              request.once('socket', (socket) => {
                if (socket.connecting)
                  socket.once('connect', () => {
                    connected = true;
                  });
                else connected = true;
              });
              return request;
            },
          },
        }),
      );
      return response.data;
    } catch (error) {
      if (isAxiosError(error)) {
        if (
          ['ECONNABORTED', 'ETIMEDOUT', 'ERR_CANCELED'].includes(
            error.code ?? '',
          )
        ) {
          if (!connected) throw new ServiceUnavailableException();
          throw new GatewayTimeoutException();
        }
        let data: unknown = error.response?.data;
        if (Buffer.isBuffer(data)) {
          try {
            data = JSON.parse(data.toString()) as unknown;
          } catch {
            data = undefined;
          }
        }
        const code =
          data && typeof data === 'object' && 'code' in data
            ? String(data.code)
            : '';
        const mapped = upstreamError(error.response?.status, data, code);
        if (mapped) throw mapped;
      }
      throw new ServiceUnavailableException();
    }
  }

  async health(service: 'workforce' | 'attendance', requestId: string) {
    const target = this.config[service];
    try {
      const response = await firstValueFrom(
        this.http.get<{ status: string; service: string }>(
          `${target.url.replace(/\/$/, '')}/health`,
          {
            timeout: this.config.timeout,
            // Explicit headers prevent client credentials and identity crossing this boundary.
            headers: {
              'X-Internal-Token': target.secret,
              'X-Request-Id': requestId,
            },
            maxRedirects: 0,
          },
        ),
      );
      if (response.data.status !== 'ok' || response.data.service !== service)
        throw new ServiceUnavailableException();
      return response.data;
    } catch (error) {
      if (
        isAxiosError(error) &&
        (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT')
      )
        throw new GatewayTimeoutException();
      throw new ServiceUnavailableException();
    }
  }
}
