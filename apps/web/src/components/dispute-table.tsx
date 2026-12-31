'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { api, query, type Page } from '@/lib/api';
import { date, money } from '@/lib/format';
import { useAppConfig } from '@/lib/hooks';
import { EmptyState, Pagination, QueryState, StatusBadge, Table } from './ui';

interface Row {
  agreementId: string;
  status: string;
  round: number;
  openedAt: string;
  arbitrator: string | null;
  _count: { evidence: number };
  escrow: { locked: string; trade: { id: string; reference: string; buyer: { name: string }; supplier: { name: string } } | null };
}

export function DisputeTable({ scope, empty }: { scope: 'party' | 'assigned' | 'all'; empty: string }) {
  const [page, setPage] = useState(1);
  const { data: config } = useAppConfig();
  const disputes = useQuery({
    queryKey: ['disputes', scope, page],
    queryFn: () => api.get<Page<Row>>(`/disputes${query({ scope, page })}`),
    refetchInterval: 15_000,
  });
  return (
    <QueryState query={disputes}>
      {(data) =>
        data.total === 0 ? (
          <EmptyState title={empty} />
        ) : (
          <>
            <Table head={['Trade', 'Parties', 'In escrow', 'Evidence', 'Opened', 'Status']}>
              {data.items.map((d) => (
                <tr key={d.agreementId}>
                  <td>
                    {d.escrow.trade ? (
                      <Link className="font-medium text-[#93bbfd] hover:underline" href={`/trades/${d.escrow.trade.id}`}>
                        {d.escrow.trade.reference}
                      </Link>
                    ) : (
                      'Made outside this platform'
                    )}
                  </td>
                  <td>{d.escrow.trade && `${d.escrow.trade.supplier.name} and ${d.escrow.trade.buyer.name}`}</td>
                  <td className="tabular-nums">{config && money(d.escrow.locked, config.token)}</td>
                  <td>{d._count.evidence}</td>
                  <td>{date(d.openedAt)}</td>
                  <td>
                    <StatusBadge status={d.status} />
                    {!d.arbitrator && d.status === 'OPEN' && <span className="block text-sm text-warn">Needs an arbitrator</span>}
                  </td>
                </tr>
              ))}
            </Table>
            <Pagination {...data} onChange={setPage} />
          </>
        )
      }
    </QueryState>
  );
}
