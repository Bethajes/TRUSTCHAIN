import { ConflictException, Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ChainService } from '../chain/chain.service.js';
import { CurrentUser, type AuthUser } from '../common/http.js';
import { ApiZodQuery, paged, pageQuery, skipTake, ZQuery, type PageQuery } from '../common/zod.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TradesService } from '../trades/trades.service.js';

@ApiTags('escrow')
@Controller('escrow')
export class EscrowController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chain: ChainService,
    private readonly trades: TradesService,
  ) {}

  /** Balance the wallet can withdraw now, read live from the contract. */
  @Get('balance')
  async balance(@CurrentUser() user: AuthUser) {
    const token = await this.chain.settlementToken();
    return { token, claimable: await this.chain.claimable(token.address, user.address) };
  }

  /** Confirmed escrow payments of the wallet. */
  @ApiZodQuery(pageQuery)
  @Get('transactions')
  async transactions(@CurrentUser() user: AuthUser, @ZQuery(pageQuery) q: PageQuery) {
    const where = { account: user.address };
    const [items, total] = await Promise.all([
      this.prisma.escrowTransaction.findMany({
        where,
        include: { escrow: { select: { trade: { select: { id: true, reference: true } } } } },
        orderBy: [{ blockNumber: 'desc' }, { id: 'desc' }],
        ...skipTake(q),
      }),
      this.prisma.escrowTransaction.count({ where }),
    ]);
    return paged(items, total, q);
  }

  /** Live contract state next to the indexed copy. Where they differ, the contract is right. */
  @Get('trades/:id')
  async live(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const trade = await this.trades.get(id, user);
    if (!trade.agreementId) throw new ConflictException('This trade has no agreement yet.');
    const live = await this.chain.liveEscrow(trade.agreementId);
    const indexed = trade.escrow;
    return {
      live,
      indexed: indexed && { status: indexed.status, locked: indexed.locked, paidToSupplier: indexed.paidToSupplier },
      inSync: (indexed?.status ?? 'NONE') === live.status && (indexed?.locked.toFixed() ?? '0') === live.locked.toString(),
    };
  }
}
