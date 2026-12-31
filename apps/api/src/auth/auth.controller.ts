import { Controller, HttpCode, Post, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { Hex } from 'viem';
import { z } from 'zod';
import { CurrentUser, Public, type AuthUser } from '../common/http.js';
import { ApiZodBody, ZBody } from '../common/zod.js';
import { AppConfig } from '../config.js';
import { SESSION_COOKIE } from './auth.guard.js';
import { AuthService } from './auth.service.js';

const signInBody = z.object({
  message: z.string().max(4000),
  signature: z
    .string()
    .regex(/^0x[0-9a-fA-F]+$/)
    .max(20_000),
});

@ApiTags('auth')
@Controller('auth')
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: AppConfig,
  ) {}

  private get cookie() {
    return {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: this.config.env.WEB_ORIGIN.startsWith('https://'),
      path: '/',
    };
  }

  /** Returns a single-use nonce for a Sign-In with Ethereum message. */
  @Public()
  @HttpCode(200)
  @Post('nonce')
  async nonce() {
    return { nonce: await this.auth.createNonce() };
  }

  @Public()
  @ApiZodBody(signInBody)
  @HttpCode(200)
  @Post('verify')
  async verify(@ZBody(signInBody) body: z.infer<typeof signInBody>, @Res({ passthrough: true }) res: Response) {
    const token = await this.auth.signIn(body.message, body.signature as Hex);
    res.cookie(SESSION_COOKIE, token, { ...this.cookie, maxAge: this.auth.sessionMs });
    return { ok: true };
  }

  @HttpCode(200)
  @Post('logout')
  async logout(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    await this.auth.signOut(user.sessionId);
    res.clearCookie(SESSION_COOKIE, this.cookie);
    return { ok: true };
  }
}
