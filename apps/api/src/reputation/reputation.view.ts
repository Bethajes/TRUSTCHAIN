import type { PrismaService } from '../prisma/prisma.service.js';

/** Reputation as counted from confirmed escrow outcomes. Raw counters are always shown next to any average. */
export async function reputationView(prisma: PrismaService, address: string) {
  const r = await prisma.reputationRecord.findUnique({ where: { address } });
  const closed = r ? r.completed + r.refunded + r.settled : 0;
  return {
    address,
    completed: r?.completed ?? 0,
    refunded: r?.refunded ?? 0,
    settled: r?.settled ?? 0,
    cancelled: r?.cancelled ?? 0,
    uniqueCounterparties: r?.uniqueCounterparties ?? 0,
    ratingCount: r?.ratingCount ?? 0,
    averageRating: r?.ratingCount ? Math.round((r.ratingSum / r.ratingCount) * 10) / 10 : null,
    completionRate: closed ? Math.round((r!.completed / closed) * 100) : null,
    volume: r?.volume.toFixed() ?? '0',
  };
}
