import {
  Catch,
  createParamDecorator,
  HttpException,
  HttpStatus,
  Logger,
  SetMetadata,
  type ArgumentsHost,
  type ExceptionFilter,
  type ExecutionContext,
} from '@nestjs/common';
import type { RoleName } from '@trustchain/shared';
import type { Request, Response } from 'express';
import { Prisma } from '../generated/prisma/client.js';

export interface AuthUser {
  id: string;
  address: string;
  sessionId: string;
  roles: RoleName[];
}
export type AppRequest = Request & { user?: AuthUser; id?: string };

export const PUBLIC = 'public';
export const ROLES = 'roles';
/** Route is reachable without a session. Everything else requires one. */
export const Public = () => SetMetadata(PUBLIC, true);
/** Requires an on-chain protocol role, as mirrored by the indexer. */
export const RequireRole = (...roles: RoleName[]) => SetMetadata(ROLES, roles);
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AppRequest>().user,
);

/** Serialises BigInt and Decimal as strings, so amounts never lose precision in JSON. */
export function installJsonSerializers() {
  Object.defineProperty(BigInt.prototype, 'toJSON', {
    value(this: bigint) {
      return this.toString();
    },
    configurable: true,
    writable: true,
  });
  Prisma.Decimal.prototype.toJSON = function (this: Prisma.Decimal) {
    return this.toFixed();
  };
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('ErrorFilter');

  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const req = http.getRequest<AppRequest>();
    const res = http.getResponse<Response>();
    let status: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Something went wrong on our side. Try again.';
    let details: unknown;

    if (error instanceof HttpException) {
      status = error.getStatus();
      const body = error.getResponse();
      message = error.message;
      if (typeof body === 'object') {
        const b = body as { message?: string | string[]; details?: unknown };
        if (b.message) message = Array.isArray(b.message) ? b.message.join(' ') : b.message;
        details = b.details;
      }
    } else if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      status = HttpStatus.NOT_FOUND;
      message = 'Not found.';
    } else if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      status = HttpStatus.CONFLICT;
      message = 'This record already exists.';
    }
    if (status >= 500) {
      this.logger.error(`${req.method} ${req.url}: ${error}`, error instanceof Error ? error.stack : undefined);
    }
    if (res.headersSent) return;
    res.status(status).json({ statusCode: status, message, details, requestId: req.id });
  }
}
