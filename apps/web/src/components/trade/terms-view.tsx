'use client';
import type { Offer, Trade } from '@/lib/api';
import { date, money, number, same } from '@/lib/format';
import { useAppConfig, useDirectory } from '@/lib/hooks';
import { DefinitionList, Table } from '../ui';

export function useNameOf(trade: Pick<Trade, 'buyer' | 'supplier'>) {
  const { data } = useDirectory();
  return (address: string) => {
    if (same(address, trade.buyer.owner.address)) return `${trade.buyer.name} (buyer)`;
    if (same(address, trade.supplier.owner.address)) return `${trade.supplier.name} (supplier)`;
    const known = [...(data?.verifiers ?? []), ...(data?.arbitrators ?? [])].find((p) => same(p.address, address));
    return known?.name ?? `${address.slice(0, 6)}…${address.slice(-4)}`;
  };
}

export function TermsView({ trade, offer }: { trade: Trade; offer: Offer }) {
  const { data: config } = useAppConfig();
  const nameOf = useNameOf(trade);
  if (!config) return null;
  const t = offer.terms;
  return (
    <div className="space-y-5">
      {offer.message && <blockquote className="rounded-lg bg-raised p-3 text-[15px]">{offer.message}</blockquote>}
      <DefinitionList
        items={[
          [
            'Total price',
            <strong key="p" className="tabular-nums">
              {money(t.totalAmount, config.token)}
            </strong>,
          ],
          ['Quantity', `${number(t.quantity)} ${trade.unit}`],
          ['Delivery', `${t.incoterm} ${t.deliveryPlace}`],
          ['Buyer must fund by', date(t.fundingDeadline)],
          ['Time to object', t.challengePeriodHours ? `${t.challengePeriodHours / 24} days after each confirmation` : 'None'],
          ['Arbitrator', t.arbitrator ? nameOf(t.arbitrator) : 'Assigned if a dispute is opened'],
          ...(t.inspectionRequirements ? [['Inspection requirements', t.inspectionRequirements] as [string, string]] : []),
          ...(t.disputeRules ? [['Dispute rules', t.disputeRules] as [string, string]] : []),
        ]}
      />
      <Table head={['Milestone', 'Confirmed by', 'Deadline', 'Payment']}>
        {t.milestones.map((m, i) => (
          <tr key={i}>
            <td>
              {i + 1}. {m.title}
            </td>
            <td>{nameOf(m.attestor)}</td>
            <td className="whitespace-nowrap">{date(m.deadline)}</td>
            <td className="whitespace-nowrap tabular-nums">{m.amount === '0' ? 'None' : money(m.amount, config.token)}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
