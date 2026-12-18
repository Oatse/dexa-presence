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
import {
  ApiCookieAuth,
  ApiExtraModels,
  ApiHeader,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { ProblemDto } from '../../common/problem.dto';
import { AuthResponseDto } from './auth-response.dto';
import { InternalClient } from '../../clients/internal.client';
import { GATEWAY_CONFIG, GatewayConfig } from '../../common/config';
import type { AuthRequest } from '../../common/session.guard';
import { LoginDto, PasswordDto } from './auth.dto';
import { sessionCookie } from './session-cookie';

@ApiTags('Authentication')
@ApiExtraModels(ProblemDto)
@ApiResponse({
  status: 401,
  description:
    'INVALID_CREDENTIALS or UNAUTHENTICATED. Login failures never disclose account existence or status.',
  content: {
    'application/problem+json': { schema: { $ref: getSchemaPath(ProblemDto) } },
  },
})
@ApiResponse({
  status: 403,
  description:
    'CSRF_REJECTED: missing or foreign Origin, or missing/incorrect X-CSRF-Token on authenticated mutations.',
  content: {
    'application/problem+json': { schema: { $ref: getSchemaPath(ProblemDto) } },
  },
})
@ApiResponse({
  status: 429,
  description: 'RATE_LIMITED',
  headers: {
    'Retry-After': {
      description: 'Seconds before retrying.',
      schema: { type: 'integer', example: 60 },
    },
  },
  content: {
    'application/problem+json': { schema: { $ref: getSchemaPath(ProblemDto) } },
  },
})
@ApiResponse({
  status: 503,
  description: 'UPSTREAM_UNAVAILABLE',
  content: {
    'application/problem+json': { schema: { $ref: getSchemaPath(ProblemDto) } },
  },
})
@ApiResponse({
  status: 504,
  description: 'UPSTREAM_TIMEOUT',
  content: {
    'application/problem+json': { schema: { $ref: getSchemaPath(ProblemDto) } },
  },
})
@Controller('auth')
export class AuthController {
  constructor(
    private readonly client: InternalClient,
    @Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig,
  ) {}

  @ApiOperation({
    summary: 'Sign in by NIK or email',
    description:
      'Sets a host-only dp_session cookie: HttpOnly, SameSite=Lax, Path=/, Max-Age=43200; Secure over HTTPS.',
  })
  @ApiHeader({
    name: 'Origin',
    required: true,
    example: 'http://127.0.0.1:8080',
  })
  @ApiOkResponse({ type: AuthResponseDto })
  @ApiResponse({
    status: 400,
    description: 'VALIDATION_FAILED',
    content: {
      'application/problem+json': {
        schema: { $ref: getSchemaPath(ProblemDto) },
      },
    },
  })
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

  @ApiOperation({
    summary: 'Resolve the current session',
    description: 'Available while a password change is required.',
  })
  @ApiCookieAuth('dp_session')
  @ApiOkResponse({ type: AuthResponseDto })
  @Get('me')
  @SetMetadata('auth:allowPasswordChange', true)
  me(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ): AuthResponse {
    res.setHeader('Cache-Control', 'no-store');
    return req.actor;
  }

  @ApiOperation({
    summary: 'Change password and rotate session',
    description:
      'Available during forced change. The previous cookie becomes invalid.',
  })
  @ApiCookieAuth('dp_session')
  @ApiHeader({
    name: 'Origin',
    required: true,
    example: 'http://127.0.0.1:8080',
  })
  @ApiHeader({
    name: 'X-CSRF-Token',
    required: true,
    example: 'fictional-csrf-token',
  })
  @ApiOkResponse({ type: AuthResponseDto })
  @ApiResponse({
    status: 400,
    description: 'VALIDATION_FAILED or WEAK_PASSWORD',
    content: {
      'application/problem+json': {
        schema: { $ref: getSchemaPath(ProblemDto) },
      },
    },
  })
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

  @ApiOperation({ summary: 'Revoke the session and clear its cookie' })
  @ApiCookieAuth('dp_session')
  @ApiHeader({
    name: 'Origin',
    required: true,
    example: 'http://127.0.0.1:8080',
  })
  @ApiNoContentResponse({
    description:
      'Session revoked; dp_session cookie cleared. Needs an allowlisted Origin but no X-CSRF-Token.',
  })
  @Post('logout')
  @HttpCode(204)
  @SetMetadata('auth:allowPasswordChange', true)
  @SetMetadata('auth:originOnly', true)
  async logout(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.client.auth<void>('logout', { token: req.sessionToken }, req.id);
    sessionCookie(res, this.config.cookieSecure);
  }
}
