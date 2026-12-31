import { Injectable } from '@nestjs/common';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';

export interface NewNotification {
  title: string;
  body: string;
  link?: string;
  dedupeKey: string;
  createdAt?: Date;
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Creates in-app notifications. The dedupe key makes repeated calls harmless. */
  async notifyUsers(userIds: string[], n: NewNotification, tx: Tx = this.prisma) {
    const data = [...new Set(userIds)].map((userId) => ({ userId, ...n }));
    if (data.length) await tx.notification.createMany({ data, skipDuplicates: true });
  }

  async notifyAddresses(tx: Tx, addresses: string[], n: NewNotification) {
    const users = await tx.user.findMany({ where: { address: { in: addresses } }, select: { id: true } });
    await this.notifyUsers(
      users.map((u) => u.id),
      n,
      tx,
    );
  }
}
