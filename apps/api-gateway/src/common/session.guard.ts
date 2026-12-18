import { timingSafeEqual } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { InternalResolveResult } from '@dexa/contracts';
import type { Request, Response } from 'express';
import { InternalClient } from '../clients/internal.client';
import { sessionCookie, sessionToken } from '../modules/auth/session-cookie';
import { GATEWAY_CONFIG, GatewayConfig } from './config';

export type AuthRequest = Request & {
  id: string;
  actor: InternalResolveResult;
  sessionToken: string;
};

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly client: InternalClient,
    private readonly reflector: Reflector,
    @Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig,
  ) {}

  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const res = context.switchToHttp().getResponse<Response>();
    const metadata = (name: string) =>
      this.reflector.getAllAndOverride<boolean>(name, [
        context.getHandler(),
        context.getClass(),
      ]);
    const mutation = !['GET', 'HEAD'].includes(req.method);
    const origin = req.get('origin');
    if (mutation && (!origin || !this.config.appOrigins.includes(origin)))
      throw new HttpException({ code: 'CSRF_REJECTED' }, 403);
    if (metadata('auth:public')) return true;
    const token = sessionToken(req);
    try {
      if (!token) throw new HttpException({ code: 'UNAUTHENTICATED' }, 401);
      req.actor = await this.client.auth<InternalResolveResult>(
        'resolve',
        { token },
        req.id,
      );
      req.sessionToken = token;
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 401)
        sessionCookie(res, this.config.cookieSecure);
      throw error;
    }
    if (req.actor.mustChangePassword && !metadata('auth:allowPasswordChange'))
      throw new HttpException({ code: 'PASSWORD_CHANGE_REQUIRED' }, 403);
    const role = this.reflector.getAllAndOverride<string>('auth:role', [
      context.getHandler(),
      context.getClass(),
    ]);
    if (role && req.actor.role !== role)
      throw new HttpException({ code: 'FORBIDDEN' }, 403);
    // Logout only ends the caller's own session; Origin plus SameSite=Lax already block cross-site use, and a stale tab's token must not trap the user.
    if (mutation && !metadata('auth:originOnly')) {
      const supplied = Buffer.from(req.get('x-csrf-token') ?? '');
      const expected = Buffer.from(req.actor.csrfToken);
      if (
        supplied.length !== expected.length ||
        !timingSafeEqual(supplied, expected)
      )
        throw new HttpException({ code: 'CSRF_REJECTED' }, 403);
    }
    return true;
  }
}
