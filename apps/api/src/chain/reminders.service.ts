import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

const DAY = 86_400_000;

@Injectable()
export class RemindersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Warns attestors once, two days before a milestone they must confirm expires. */
  @Cron(CronExpression.EVERY_10_MINUTES, { waitForCompletion: true })
  async milestoneDeadlines() {
    const now = Date.now();
    const due = await this.prisma.tradeMilestone.findMany({
      where: {
        status: { not: 'PASSED' },
        deadline: { gt: new Date(now), lt: new Date(now + 2 * DAY) },
        trade: { status: 'ACTIVE' },
      },
      include: { trade: { select: { id: true, reference: true } } },
    });
    for (const m of due) {
      await this.notifications.notifyAddresses(this.prisma, [m.attestor], {
        title: `${m.trade.reference}: milestone ${m.index + 1} is due soon`,
        body: `"${m.title}" must be confirmed before ${m.deadline.toISOString().slice(0, 16).replace('T', ' ')} UTC.`,
        link: `/trades/${m.tradeId}`,
        dedupeKey: `due:${m.tradeId}:${m.index}`,
      });
    }
  }
}
