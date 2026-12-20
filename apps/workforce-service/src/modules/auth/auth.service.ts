import { createHash, randomBytes } from 'node:crypto';
import {
  HttpException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Algorithm, hash, verify } from '@node-rs/argon2';
import type {
  InternalLoginResult,
  InternalResolveResult,
} from '@dexa/contracts';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma.service';
import { nik } from '../employees/employees.service';
import { AuthRedis } from './auth.redis';

type Account = Prisma.AccountGetPayload<{ include: { employee: true } }>;
type Session = {
  employeeId: string;
  sessionVersion: number;
  csrfToken: string;
};
const DUMMY_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$oj/iV7V7ivT6eEOKg9nMog$dQxUoSXbV877VBtBTZkQcIWBNWo5fkrlgeS88N/9GtE';
const INCREMENT_FAILURE = `local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], 900) end
return n`;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: AuthRedis,
  ) {}

  private key(token: string) {
    return `session:${createHash('sha256').update(token).digest('hex')}`;
  }

  private actor(account: Account, csrfToken: string): InternalResolveResult {
    return {
      employeeId: account.employeeId,
      nik: nik(account.employee.employeeNumber),
      fullName: account.employee.fullName,
      joinDate: account.employee.joinDate.toISOString().slice(0, 10),
      role: account.role,
      mustChangePassword: account.mustChangePassword,
      csrfToken,
    };
  }

  private async createSession(account: Account): Promise<InternalLoginResult> {
    const token = randomBytes(32).toString('base64url');
    const csrfToken = randomBytes(32).toString('base64url');
    const session: Session = {
      employeeId: account.employeeId,
      sessionVersion: account.sessionVersion,
      csrfToken,
    };
    await this.redis.client.set(
      this.key(token),
      JSON.stringify(session),
      'EX',
      43200,
    );
    return { token, actor: this.actor(account, csrfToken) };
  }

  /** Counts the attempt before verifying, so concurrent guesses cannot pass the limit. Success clears the key. */
  private async reserveAttempt(key: string) {
    const attempts = Number(
      await this.redis.client.eval(INCREMENT_FAILURE, 1, key),
    );
    if (attempts > 5) {
      const retryAfter = Math.max(1, await this.redis.client.ttl(key));
      throw new HttpException({ code: 'RATE_LIMITED', retryAfter }, 429);
    }
  }

  async login(
    identifier: string,
    password: string,
  ): Promise<InternalLoginResult> {
    const normalized = identifier.trim().toLowerCase();
    const nik = /^emp-(\d+)$/.exec(normalized);
    const number = Number(nik?.[1]);
    const account =
      nik && (!Number.isSafeInteger(number) || number > 4294967295)
        ? null
        : await this.prisma.account.findFirst({
            where: {
              employee: nik
                ? { employeeNumber: number }
                : { workEmail: normalized },
            },
            include: { employee: true },
          });
    // Unknown identifiers lock out too, so a 429 never reveals that an account exists.
    const failureKey = account
      ? `auth:fail:${account.employeeId}`
      : `auth:fail:unknown:${createHash('sha256').update(normalized).digest('hex')}`;
    await this.reserveAttempt(failureKey);
    const valid = await verify(account?.passwordHash ?? DUMMY_HASH, password);
    if (!valid || !account || account.employee.status !== 'ACTIVE')
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS' });
    await this.redis.client.del(failureKey);
    await this.prisma.account.update({
      where: { employeeId: account.employeeId },
      data: { lastLoginAt: new Date() },
    });
    return this.createSession(account);
  }

  private async load(token: string) {
    const raw = await this.redis.client.get(this.key(token));
    let session: unknown;
    try {
      session = raw ? JSON.parse(raw) : null;
    } catch {
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED' });
    }
    if (
      !session ||
      typeof session !== 'object' ||
      !('employeeId' in session) ||
      typeof session.employeeId !== 'string' ||
      !('sessionVersion' in session) ||
      !Number.isSafeInteger(session.sessionVersion) ||
      !('csrfToken' in session) ||
      typeof session.csrfToken !== 'string'
    )
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED' });
    const account = await this.prisma.account.findUnique({
      where: { employeeId: session.employeeId },
      include: { employee: true },
    });
    if (
      !account ||
      account.employee.status !== 'ACTIVE' ||
      account.sessionVersion !== session.sessionVersion
    )
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED' });
    return { account, csrfToken: session.csrfToken };
  }

  async resolve(token: string): Promise<InternalResolveResult> {
    const { account, csrfToken } = await this.load(token);
    return this.actor(account, csrfToken);
  }

  async logout(token: string) {
    await this.redis.client.del(this.key(token));
  }

  async password(
    token: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<InternalLoginResult> {
    const { account } = await this.load(token);
    // A stolen session must not allow unlimited guesses of the current password.
    const failureKey = `auth:fail:${account.employeeId}`;
    await this.reserveAttempt(failureKey);
    if (!(await verify(account.passwordHash, currentPassword)))
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS' });
    await this.redis.client.del(failureKey);
    if (
      newPassword.length < 8 ||
      newPassword.length > 128 ||
      newPassword === currentPassword
    )
      throw new HttpException({ code: 'WEAK_PASSWORD' }, 400);
    const passwordHash = await hash(newPassword, {
      algorithm: Algorithm.Argon2id,
    });
    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.account.updateMany({
        where: {
          employeeId: account.employeeId,
          sessionVersion: account.sessionVersion,
          employee: { status: 'ACTIVE' },
        },
        data: {
          passwordHash,
          mustChangePassword: false,
          passwordChangedAt: new Date(),
          sessionVersion: { increment: 1 },
        },
      });
      if (result.count !== 1)
        throw new UnauthorizedException({ code: 'UNAUTHENTICATED' });
      return tx.account.findUniqueOrThrow({
        where: { employeeId: account.employeeId },
        include: { employee: true },
      });
    });
    await this.redis.client.del(this.key(token));
    return this.createSession(updated);
  }
}
