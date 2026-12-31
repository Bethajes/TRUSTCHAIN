import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../common/http.js';
import { ApiZodQuery, paged, pageQuery, skipTake, ZQuery } from '../common/zod.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

const query = pageQuery.extend({
  scope: z.enum(['party', 'assigned', 'all']).default('party'),
  open: z.enum(['true', 'false']).optional(),
});

@ApiTags('disputes')
@Controller('disputes')
export class DisputesController {
  constructor(private readonly prisma: PrismaService) {}

  /** `party`: own trades. `assigned`: cases to arbitrate. `all`: needs DISPUTE_MANAGER_ROLE, otherwise falls back to party. */
  @ApiZodQuery(query)
  @Get()
  async list(@CurrentUser() user: AuthUser, @ZQuery(query) q: z.infer<typeof query>) {
    const own: Prisma.DisputeWhereInput = { escrow: { OR: [{ buyer: user.address }, { supplier: user.address }] } };
    const scope: Prisma.DisputeWhereInput =
      q.scope === 'assigned' ? { arbitrator: user.address } : q.scope === 'all' && user.roles.includes('DISPUTE_MANAGER_ROLE') ? {} : own;
    const where: Prisma.DisputeWhereInput = {
      ...scope,
      ...(q.open ? { status: q.open === 'true' ? { in: ['OPEN', 'DECIDED'] } : { notIn: ['OPEN', 'DECIDED'] } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.dispute.findMany({
        where,
        include: {
          _count: { select: { evidence: true } },
          escrow: {
            select: {
              locked: true,
              totalAmount: true,
              buyer: true,
              supplier: true,
              trade: {
                select: { id: true, reference: true, buyer: { select: { name: true } }, supplier: { select: { name: true } } },
              },
            },
          },
        },
        orderBy: { openedAt: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.dispute.count({ where }),
    ]);
    return paged(items, total, q);
  }
}
