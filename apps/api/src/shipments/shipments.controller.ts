import { BadRequestException, ConflictException, Controller, ForbiddenException, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../common/http.js';
import { ApiZodBody, ZBody, zText } from '../common/zod.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TradesService } from '../trades/trades.service.js';

const shipmentBody = z.object({
  carrier: zText(120),
  trackingRef: zText(120),
  origin: zText(200),
  destination: zText(200),
  eta: z.iso.datetime().optional(),
});
const eventBody = z.object({
  status: z.enum(['PLANNED', 'IN_TRANSIT', 'AT_CUSTOMS', 'DELIVERED']),
  location: zText(200),
  note: z.string().trim().max(1000).default(''),
  occurredAt: z.iso.datetime(),
  fileId: z.uuid().optional(),
});

/**
 * Operational tracking, kept off-chain. It informs the parties but never releases money:
 * only milestone attestations in the TradeAgreement contract do that.
 */
@ApiTags('shipments')
@Controller('trades/:id/shipment')
export class ShipmentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly trades: TradesService,
    private readonly notifications: NotificationsService,
  ) {}

  @ApiZodBody(shipmentBody)
  @Put()
  async upsert(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(shipmentBody) body: z.infer<typeof shipmentBody>,
  ) {
    const trade = await this.trades.get(id, user);
    if (!trade.myRoles.includes('SUPPLIER')) throw new ForbiddenException('Only the supplier can set up the shipment.');
    if (trade.status !== 'ACTIVE') throw new ConflictException('A shipment needs a funded, active trade.');
    return this.prisma.shipment.upsert({ where: { tradeId: id }, create: { ...body, tradeId: id }, update: body });
  }

  @ApiZodBody(eventBody)
  @Post('events')
  async addEvent(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ZBody(eventBody) body: z.infer<typeof eventBody>) {
    const trade = await this.trades.get(id, user);
    if (!trade.myRoles.some((r) => r === 'SUPPLIER' || r === 'ATTESTOR'))
      throw new ForbiddenException('Only the supplier and the named verifiers can report shipment events.');
    if (!trade.shipment) throw new ConflictException('Set up the shipment first.');
    if (new Date(body.occurredAt).getTime() > Date.now() + 60_000) throw new BadRequestException('The event time cannot be in the future.');
    if (body.fileId && !trade.files.some((f) => f.id === body.fileId))
      throw new BadRequestException('Attach a document that belongs to this trade.');
    const event = await this.prisma.$transaction(async (tx) => {
      const created = await tx.shipmentEvent.create({
        data: { ...body, shipmentId: trade.shipment!.id, reportedBy: user.address },
      });
      const latest = await tx.shipmentEvent.findFirstOrThrow({
        where: { shipmentId: trade.shipment!.id },
        orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
      });
      await tx.shipment.update({ where: { id: trade.shipment!.id }, data: { status: latest.status } });
      return created;
    });
    const recipients = trade.parties.filter((p) => p.userId && p.address !== user.address && p.role !== 'ARBITRATOR');
    await this.notifications.notifyUsers(
      recipients.map((p) => p.userId!),
      {
        title: `${trade.reference}: shipment update`,
        body: `${body.status.replace('_', ' ').toLowerCase()} at ${body.location}`,
        link: `/trades/${id}`,
        dedupeKey: `shipment:${event.id}`,
      },
    );
    return event;
  }
}
