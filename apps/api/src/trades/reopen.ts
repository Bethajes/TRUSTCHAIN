import type { TradeStatus } from '../generated/prisma/client.js';
import type { Tx } from '../prisma/prisma.service.js';

/** Returns accepted but unregistered terms to negotiation, once their signatures can no longer be used. */
export async function reopenNegotiation(tx: Tx, trade: { id: string; status: TradeStatus }) {
  const { count } = await tx.tradeAgreement.updateMany({
    where: { id: trade.id, status: trade.status },
    data: { status: 'NEGOTIATING', agreementId: null },
  });
  if (count !== 1) return false;
  await tx.tradeMilestone.deleteMany({ where: { tradeId: trade.id } });
  await tx.tradeParty.deleteMany({ where: { tradeId: trade.id, role: { in: ['ATTESTOR', 'ARBITRATOR'] } } });
  await tx.tradeParty.updateMany({ where: { tradeId: trade.id }, data: { signature: null, signedAt: null } });
  return true;
}
