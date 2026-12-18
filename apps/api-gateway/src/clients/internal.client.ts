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
import { isAxiosError } from 'axios';
import { firstValueFrom } from 'rxjs';
import { GATEWAY_CONFIG, GatewayConfig } from '../common/config';

@Injectable()
export class InternalClient {
  constructor(
    private readonly http: HttpService,
    @Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig,
  ) {}

  async auth<T>(
    action: 'login' | 'resolve' | 'logout' | 'password',
    body: object,
    requestId: string,
  ): Promise<T> {
    const target = this.config.workforce;
    let connected = false;
    try {
      const response = await firstValueFrom(
        this.http.post<T>(
          `${target.url.replace(/\/$/, '')}/internal/auth/${action}`,
          body,
          {
            timeout: this.config.timeout,
            signal: AbortSignal.timeout(this.config.timeout),
            headers: {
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
          },
        ),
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
        const status = error.response?.status;
        const data: unknown = error.response?.data;
        const code =
          data && typeof data === 'object' && 'code' in data
            ? data.code
            : undefined;
        if (status === 429 && code === 'RATE_LIMITED') {
          const retry =
            data && typeof data === 'object' && 'retryAfter' in data
              ? data.retryAfter
              : undefined;
          throw new HttpException(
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
          ['INVALID_CREDENTIALS', 'UNAUTHENTICATED'].includes(String(code))
        )
          throw new HttpException(
            { code: action === 'resolve' ? 'UNAUTHENTICATED' : code },
            401,
          );
        if (
          status === 400 &&
          ['VALIDATION_FAILED', 'WEAK_PASSWORD'].includes(String(code))
        )
          throw new HttpException({ code }, 400);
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
