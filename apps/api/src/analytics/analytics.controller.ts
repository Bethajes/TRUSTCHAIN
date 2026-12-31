import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequireRole, type AuthUser } from '../common/http.js';
import { PrismaService } from '../prisma/prisma.service.js';

interface MonthRow {
  month: Date;
  trades: bigint;
  volume: string;
}

@ApiTags('analytics')
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('me')
  async mine(@CurrentUser() user: AuthUser) {
    const party = { parties: { some: { address: user.address, role: { in: ['BUYER' as const, 'SUPPLIER' as const] } } } };
    const [byStatus, asBuyer, asSupplier, monthly] = await Promise.all([
      this.prisma.tradeAgreement.groupBy({ by: ['status'], where: party, _count: true }),
      this.prisma.escrow.aggregate({ where: { buyer: user.address }, _sum: { locked: true, paidToSupplier: true, refundedToBuyer: true } }),
      this.prisma.escrow.aggregate({ where: { supplier: user.address }, _sum: { locked: true, paidToSupplier: true, fees: true } }),
      this.prisma.$queryRaw<MonthRow[]>`
        SELECT date_trunc('month', "fundedAt") AS month, count(*) AS trades, sum("totalAmount")::text AS volume
        FROM "Escrow"
        WHERE (buyer = ${user.address} OR supplier = ${user.address}) AND "fundedAt" > now() - interval '12 months'
        GROUP BY 1 ORDER BY 1`,
    ]);
    return {
      byStatus: Object.fromEntries(byStatus.map((r) => [r.status, r._count])),
      buyer: {
        locked: asBuyer._sum.locked ?? '0',
        paid: asBuyer._sum.paidToSupplier ?? '0',
        refunded: asBuyer._sum.refundedToBuyer ?? '0',
      },
      supplier: {
        locked: asSupplier._sum.locked ?? '0',
        earned: asSupplier._sum.paidToSupplier ?? '0',
        fees: asSupplier._sum.fees ?? '0',
      },
      monthly,
    };
  }

  @RequireRole('DEFAULT_ADMIN_ROLE')
  @Get('platform')
  async platform() {
    const [users, businesses, products, byStatus, escrows, disputes, batches, categories, monthly] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.business.groupBy({ by: ['status'], _count: true }),
      this.prisma.product.count({ where: { active: true } }),
      this.prisma.tradeAgreement.groupBy({ by: ['status'], _count: true }),
      this.prisma.escrow.aggregate({ _sum: { locked: true, paidToSupplier: true, refundedToBuyer: true, fees: true }, _count: true }),
      this.prisma.dispute.groupBy({ by: ['status'], _count: true }),
      this.prisma.productBatch.count(),
      this.prisma.$queryRaw<{ category: string; volume: string }[]>`
        SELECT p.category::text AS category, sum(e."totalAmount")::text AS volume
        FROM "Escrow" e JOIN "TradeAgreement" t ON t.id = e."tradeId" JOIN "Product" p ON p.id = t."productId"
        WHERE e."fundedAt" IS NOT NULL GROUP BY 1 ORDER BY sum(e."totalAmount") DESC`,
      this.prisma.$queryRaw<MonthRow[]>`
        SELECT date_trunc('month', "fundedAt") AS month, count(*) AS trades, sum("totalAmount")::text AS volume
        FROM "Escrow" WHERE "fundedAt" > now() - interval '12 months' GROUP BY 1 ORDER BY 1`,
    ]);
    const count = (rows: { status: string; _count: number }[]) => Object.fromEntries(rows.map((r) => [r.status, r._count]));
    return {
      users,
      businesses: count(businesses),
      products,
      batches,
      trades: count(byStatus),
      disputes: count(disputes),
      escrow: {
        count: escrows._count,
        locked: escrows._sum.locked ?? '0',
        paid: escrows._sum.paidToSupplier ?? '0',
        refunded: escrows._sum.refundedToBuyer ?? '0',
        fees: escrows._sum.fees ?? '0',
      },
      categories,
      monthly,
    };
  }
}
