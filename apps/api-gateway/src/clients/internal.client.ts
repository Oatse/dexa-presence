import { HttpService } from '@nestjs/axios';
import {
  GatewayTimeoutException,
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
