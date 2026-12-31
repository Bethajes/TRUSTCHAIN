import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { RoleName } from '@trustchain/shared';
import { PUBLIC, ROLES, type AppRequest } from '../common/http.js';
import { AppConfig } from '../config.js';
import { AuthService } from './auth.service.js';

export const SESSION_COOKIE = 'tc_session';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
    private readonly config: AppConfig,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AppRequest>();

    // CSRF: browsers always send Origin on cross-site writes. The cookie is also SameSite=Lax.
    const origin = req.header('origin');
    if (req.method !== 'GET' && req.method !== 'HEAD' && origin && origin !== new URL(this.config.env.WEB_ORIGIN).origin)
      throw new ForbiddenException('Requests from this origin are not allowed.');

    const token = (req.cookies as Record<string, unknown> | undefined)?.[SESSION_COOKIE];
    if (typeof token === 'string') req.user = (await this.auth.authenticate(token)) ?? undefined;

    const targets = [ctx.getHandler(), ctx.getClass()];
    const roles = this.reflector.getAllAndOverride<RoleName[] | undefined>(ROLES, targets);
    if (!roles && this.reflector.getAllAndOverride<boolean>(PUBLIC, targets)) return true;
    if (!req.user) throw new UnauthorizedException('Sign in to continue.');
    if (roles && !roles.some((r) => req.user!.roles.includes(r)))
      throw new ForbiddenException('Your wallet does not have the role this needs.');
    return true;
  }
}
