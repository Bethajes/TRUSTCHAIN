import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { publicBusiness } from '../businesses/businesses.controller.js';
import { ChainService } from '../chain/chain.service.js';
import { CurrentUser, Public, type AuthUser } from '../common/http.js';
import { ApiZodQuery, paged, pageQuery, skipTake, zHash, ZQuery } from '../common/zod.js';
import { PrismaService } from '../prisma/prisma.service.js';

const batchQuery = pageQuery.extend({ scope: z.enum(['mine', 'custody', 'all']).default('mine') });

@ApiTags('verification')
@Controller('verification')
export class VerificationController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chain: ChainService,
  ) {}

  /** Milestones the wallet is named to confirm. `ready` means all earlier milestones have passed. */
  @Get('tasks')
  async tasks(@CurrentUser() user: AuthUser) {
    const milestones = await this.prisma.tradeMilestone.findMany({
      where: { attestor: user.address, status: { not: 'PASSED' }, trade: { status: 'ACTIVE' } },
      include: {
        trade: {
          select: {
            id: true,
            reference: true,
            agreementId: true,
            product: { select: { name: true } },
            supplier: { select: { name: true } },
            buyer: { select: { name: true } },
            milestones: { select: { index: true, status: true } },
          },
        },
      },
      orderBy: { deadline: 'asc' },
      take: 100,
    });
    return milestones.map(({ trade: { milestones: all, ...trade }, ...m }) => ({
      ...m,
      trade,
      ready: all.every((o) => o.index >= m.index || o.status === 'PASSED'),
    }));
  }

  /** Attestations the wallet has made. */
  @Get('attestations')
  attestations(@CurrentUser() user: AuthUser) {
    return this.prisma.verificationAttestation.findMany({
      where: { attestor: user.address },
      orderBy: { attestedAt: 'desc' },
      take: 100,
    });
  }

  @ApiZodQuery(batchQuery)
  @Get('batches')
  async batches(@CurrentUser() user: AuthUser, @ZQuery(batchQuery) q: z.infer<typeof batchQuery>) {
    const where =
      q.scope === 'mine'
        ? { supplier: user.address }
        : q.scope === 'custody'
          ? { OR: [{ custodian: user.address, supplier: { not: user.address } }, { offeredTo: user.address }] }
          : {};
    const [items, total] = await Promise.all([
      this.prisma.productBatch.findMany({
        where,
        include: { _count: { select: { documents: true } } },
        orderBy: { createdAt: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.productBatch.count({ where }),
    ]);
    return paged(items, total, q);
  }

  /** Public provenance record behind each QR code. */
  @Public()
  @Get('batches/:id')
  async batch(@Param('id') raw: string) {
    const id = zHash.safeParse(raw);
    if (!id.success) throw new NotFoundException('This batch id is not valid.');
    const batch = await this.prisma.productBatch.findUnique({
      where: { batchId: id.data },
      include: { documents: { orderBy: { addedAt: 'asc' } }, custody: { orderBy: { occurredAt: 'asc' } } },
    });
    if (!batch) throw new NotFoundException('No confirmed batch has this id.');
    const people = [
      batch.supplier,
      batch.custodian,
      ...batch.documents.map((d) => d.addedBy),
      ...batch.custody.flatMap((c) => [c.from, c.to]),
    ];
    const inspections = await this.prisma.verificationAttestation.findMany({
      where: { subject: 'BATCH', subjectId: batch.batchId },
      orderBy: { attestedAt: 'asc' },
    });
    people.push(...inspections.map((i) => i.attestor));
    const [businesses, live] = await Promise.all([
      this.prisma.business.findMany({ where: { owner: { address: { in: people } } }, select: publicBusiness }),
      this.chain.liveBatch(batch.batchId).catch(() => null),
    ]);
    return {
      ...batch,
      inspections,
      names: Object.fromEntries(businesses.map((b) => [b.owner.address, { id: b.id, name: b.name, status: b.status }])),
      /** null when the node could not be reached. */
      matchesChain:
        live &&
        live.metadataHash === batch.metadataHash &&
        live.supplier.toLowerCase() === batch.supplier &&
        live.custodian.toLowerCase() === batch.custodian,
    };
  }
}
