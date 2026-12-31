import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnprocessableEntityException,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Response } from 'express';
import { catchError, from, mergeMap, switchMap, throwError, type Observable } from 'rxjs';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AppRequest } from './http.js';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Records who changed what. Bodies are not stored, because they can contain private data. */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    if (!MUTATING.has(req.method)) return next.handle();
    const write = (outcome: string) =>
      this.prisma.auditLog.create({
        data: {
          actor: req.user?.address,
          action: `${ctx.getClass().name.replace('Controller', '')}.${ctx.getHandler().name}`,
          entity: ctx.getClass().name.replace('Controller', ''),
          entityId: typeof req.params.id === 'string' ? req.params.id : undefined,
          detail: { outcome },
          ip: req.ip,
          requestId: req.id,
        },
      });
    return next.handle().pipe(
      mergeMap(async (value) => {
        await write('ok');
        return value;
      }),
      catchError((error) =>
        from(write(`error ${error?.status ?? 500}`).catch(() => undefined)).pipe(switchMap(() => throwError(() => error))),
      ),
    );
  }
}

/**
 * Honours an `Idempotency-Key` header on POST: a repeated key returns the first response instead of running again.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaService) {}

  async intercept(ctx: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const http = ctx.switchToHttp();
    const req = http.getRequest<AppRequest>();
    const res = http.getResponse<Response>();
    const key = req.header('idempotency-key');
    if (!key || req.method !== 'POST' || !req.user) return next.handle();
    if (key.length > 128) throw new BadRequestException('Idempotency-Key is too long.');

    const userId = req.user.id;
    const requestHash = createHash('sha256')
      .update(`${req.originalUrl}\n${JSON.stringify(req.body ?? null)}`)
      .digest('hex');
    const { count } = await this.prisma.idempotencyKey.createMany({
      data: [{ userId, key, requestHash }],
      skipDuplicates: true,
    });
    const where = { userId_key: { userId, key } };
    if (count === 0) {
      const saved = await this.prisma.idempotencyKey.findUnique({ where });
      if (saved && saved.requestHash !== requestHash)
        throw new UnprocessableEntityException('This Idempotency-Key was used for a different request.');
      if (!saved || saved.statusCode === null) throw new ConflictException('The first request is still running.');
      res.status(saved.statusCode);
      res.setHeader('Idempotent-Replay', 'true');
      return from([saved.response]);
    }
    return next.handle().pipe(
      mergeMap(async (value) => {
        const response = JSON.parse(JSON.stringify(value ?? null)) as Prisma.InputJsonValue | null;
        await this.prisma.idempotencyKey.update({
          where,
          data: { statusCode: res.statusCode, response: response ?? Prisma.JsonNull },
        });
        return value;
      }),
      // A failed request may be retried with the same key.
      catchError((error) =>
        from(this.prisma.idempotencyKey.deleteMany({ where: { userId, key } })).pipe(
          switchMap(() => throwError(() => error)),
        ),
      ),
    );
  }
}
