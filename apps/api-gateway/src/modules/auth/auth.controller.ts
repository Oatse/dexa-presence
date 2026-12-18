import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Patch,
  Post,
  Req,
  Res,
  SetMetadata,
} from '@nestjs/common';
import type { AuthResponse, InternalLoginResult } from '@dexa/contracts';
import type { Request, Response } from 'express';
import { InternalClient } from '../../clients/internal.client';
import { GATEWAY_CONFIG, GatewayConfig } from '../../common/config';
import type { AuthRequest } from '../../common/session.guard';
import { LoginDto, PasswordDto } from './auth.dto';
import { sessionCookie } from './session-cookie';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly client: InternalClient,
    @Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig,
  ) {}

  @Post('login')
  @HttpCode(200)
  @SetMetadata('auth:public', true)
  @SetMetadata('auth:login', true)
  async login(
    @Body() body: LoginDto,
    @Req() req: Request & { id: string },
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const result = await this.client.auth<InternalLoginResult>(
      'login',
      body,
      req.id,
    );
    sessionCookie(res, this.config.cookieSecure, result.token);
    res.setHeader('Cache-Control', 'no-store');
    return result.actor;
  }

  @Get('me')
  @SetMetadata('auth:allowPasswordChange', true)
  me(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ): AuthResponse {
    res.setHeader('Cache-Control', 'no-store');
    return req.actor;
  }

  @Patch('password')
  @SetMetadata('auth:allowPasswordChange', true)
  async password(
    @Body() body: PasswordDto,
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const result = await this.client.auth<InternalLoginResult>(
      'password',
      { token: req.sessionToken, ...body },
      req.id,
    );
    sessionCookie(res, this.config.cookieSecure, result.token);
    res.setHeader('Cache-Control', 'no-store');
    return result.actor;
  }

  @Post('logout')
  @HttpCode(204)
  @SetMetadata('auth:allowPasswordChange', true)
  async logout(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.client.auth<void>('logout', { token: req.sessionToken }, req.id);
    sessionCookie(res, this.config.cookieSecure);
  }
}
