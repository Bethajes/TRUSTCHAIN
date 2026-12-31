'use client';
import Link from 'next/link';
import type { TradeListItem } from '@/lib/api';
import { date, label, money, number } from '@/lib/format';
import { useAppConfig } from '@/lib/hooks';
import { StatusBadge, Table } from '../ui';

export function TradeTable({ trades }: { trades: TradeListItem[] }) {
  const { data: config } = useAppConfig();
  return (
    <Table head={['Trade', 'Product', 'Partner', 'Your role', 'Value', 'Status', 'Updated']}>
      {trades.map((t) => {
        const roles = t.parties.map((p) => p.role);
        return (
          <tr key={t.id}>
            <td>
              <Link href={`/trades/${t.id}`} className="whitespace-nowrap font-medium text-[#93bbfd] underline-offset-4 hover:underline">
                {t.reference}
              </Link>
            </td>
            <td>
              {t.product.name}
              <span className="block text-sm text-muted">
                {number(t.quantity)} {t.unit}
              </span>
            </td>
            <td>
              {roles.includes('BUYER')
                ? t.supplier.name
                : roles.includes('SUPPLIER')
                  ? t.buyer.name
                  : `${t.supplier.name} to ${t.buyer.name}`}
            </td>
            <td>{roles.map((r) => (r === 'ATTESTOR' ? 'Verifier' : label(r))).join(', ')}</td>
            <td className="whitespace-nowrap tabular-nums">
              {t.escrow && config ? money(t.escrow.totalAmount, config.token) : 'Not agreed'}
            </td>
            <td>
              <StatusBadge status={t.status} />
            </td>
            <td className="whitespace-nowrap text-muted">{date(t.updatedAt)}</td>
          </tr>
        );
      })}
    </Table>
  );
}
