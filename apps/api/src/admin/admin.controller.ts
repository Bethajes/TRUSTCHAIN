import { ConflictException, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { roleManagerAbi, tradeEscrowAbi } from '@trustchain/shared';
import { erc20Abi } from 'viem';
import { z } from 'zod';
import { ChainService } from '../chain/chain.service.js';
import { IndexerService } from '../chain/indexer.service.js';
import { CurrentUser, RequireRole, type AuthUser } from '../common/http.js';
import { ApiZodBody, ApiZodQuery, paged, pageQuery, skipTake, ZBody, ZQuery, type PageQuery } from '../common/zod.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

const reviewBody = z.object({ approve: z.boolean(), note: z.string().trim().max(1000).default('') });
const userQuery = pageQuery.extend({ search: z.string().trim().max(100).optional() });
const verificationQuery = pageQuery.extend({ status: z.enum(['PENDING', 'VERIFIED', 'REJECTED']).default('PENDING') });

@ApiTags('admin')
@RequireRole('DEFAULT_ADMIN_ROLE')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chain: ChainService,
    private readonly indexer: IndexerService,
    private readonly notifications: NotificationsService,
  ) {}

  @ApiZodQuery(userQuery)
  @Get('users')
  async users(@ZQuery(userQuery) q: z.infer<typeof userQuery>) {
    const contains = { contains: q.search ?? '', mode: 'insensitive' as const };
    const where = q.search
      ? { OR: [{ address: contains }, { displayName: contains }, { business: { name: contains } }] }
      : {};
    const [items, total, grants] = await Promise.all([
      this.prisma.user.findMany({ where, include: { business: true }, orderBy: { createdAt: 'desc' }, ...skipTake(q) }),
      this.prisma.user.count({ where }),
      this.prisma.roleGrant.findMany(),
    ]);
    const withRoles = items.map((u) => ({ ...u, roles: grants.filter((g) => g.address === u.address).map((g) => g.role) }));
    return paged(withRoles, total, q);
  }

  @Get('roles')
  roles() {
    return this.prisma.roleGrant.findMany({ orderBy: [{ role: 'asc' }, { grantedAt: 'asc' }] });
  }

  @ApiZodQuery(verificationQuery)
  @Get('verifications')
  async verifications(@ZQuery(verificationQuery) q: z.infer<typeof verificationQuery>) {
    const where = { status: q.status };
    const [items, total] = await Promise.all([
      this.prisma.businessVerification.findMany({
        where,
        include: { business: { include: { owner: true } }, file: { select: { id: true, name: true, contentHash: true } } },
        orderBy: { createdAt: 'asc' },
        ...skipTake(q),
      }),
      this.prisma.businessVerification.count({ where }),
    ]);
    return paged(items, total, q);
  }

  @ApiZodBody(reviewBody)
  @HttpCode(200)
  @Post('verifications/:id/review')
  async review(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(reviewBody) body: z.infer<typeof reviewBody>,
  ) {
    const status = body.approve ? 'VERIFIED' : 'REJECTED';
    const business = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.businessVerification.updateMany({
        where: { id, status: 'PENDING' },
        data: { status, reviewerId: user.id, reviewNote: body.note, reviewedAt: new Date() },
      });
      if (count !== 1) throw new ConflictException('This request was already reviewed.');
      const { businessId } = await tx.businessVerification.findUniqueOrThrow({ where: { id } });
      return tx.business.update({ where: { id: businessId }, data: { status } });
    });
    await this.notifications.notifyUsers([business.ownerId], {
      title: body.approve ? 'Your business is verified' : 'Your verification was rejected',
      body: body.note || (body.approve ? 'Your profile now shows the verified badge.' : 'You can send a new document.'),
      link: '/settings',
      dedupeKey: `verification:${id}`,
    });
    return { status };
  }

  @ApiZodQuery(pageQuery)
  @Get('audit-logs')
  async auditLogs(@ZQuery(pageQuery) q: PageQuery) {
    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({ orderBy: { id: 'desc' }, ...skipTake(q) }),
      this.prisma.auditLog.count(),
    ]);
    return paged(items, total, q);
  }

  /** Live contract health: solvency per token, pause state and indexer progress. */
  @Get('system')
  async system() {
    const { client, deployment } = this.chain;
    const token = await this.chain.settlementToken();
    const [held, owed, pausedUntil, pendingEvents, recent] = await Promise.all([
      client.readContract({ address: token.address, abi: erc20Abi, functionName: 'balanceOf', args: [deployment.tradeEscrow] }),
      client.readContract({ address: deployment.tradeEscrow, abi: tradeEscrowAbi, functionName: 'liabilities', args: [token.address] }),
      client.readContract({ address: deployment.roleManager, abi: roleManagerAbi, functionName: 'pausedUntil' }),
      this.prisma.blockchainEvent.count({ where: { projectedAt: null } }),
      this.prisma.blockchainEvent.findMany({ orderBy: [{ blockNumber: 'desc' }, { logIndex: 'desc' }], take: 25 }),
    ]);
    return {
      deployment,
      token,
      escrow: { held, owed, solvent: held >= owed },
      pausedUntil: pausedUntil > 0n ? new Date(Number(pausedUntil) * 1000) : null,
      indexer: { ...this.indexer.state, pendingEvents },
      recentEvents: recent,
    };
  }

  /** Rebuilds every chain-derived table from the stored events. */
  @HttpCode(202)
  @Post('indexer/rebuild')
  async rebuild() {
    await this.indexer.rebuild();
    return { ok: true };
  }
}
