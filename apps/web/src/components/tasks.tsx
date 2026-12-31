'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { api } from '@/lib/api';
import { date } from '@/lib/format';
import { Badge, EmptyState, QueryState, Table } from './ui';

interface Task {
  tradeId: string;
  index: number;
  title: string;
  deadline: string;
  ready: boolean;
  trade: { id: string; reference: string; product: { name: string }; supplier: { name: string }; buyer: { name: string } };
}

export const useTasks = () =>
  useQuery({ queryKey: ['tasks'], queryFn: () => api.get<Task[]>('/verification/tasks'), refetchInterval: 15_000 });

/** Milestones that wait for the signed-in wallet. */
export function TaskList() {
  const tasks = useTasks();
  return (
    <QueryState query={tasks}>
      {(items) =>
        items.length === 0 ? (
          <EmptyState title="Nothing to confirm">Milestones that name your wallet appear here once a trade is funded.</EmptyState>
        ) : (
          <Table head={['Milestone', 'Trade', 'Deadline', 'State']}>
            {items.map((t) => (
              <tr key={`${t.tradeId}${t.index}`}>
                <td className="font-medium">{t.title}</td>
                <td>
                  <Link className="text-[#93bbfd] hover:underline" href={`/trades/${t.trade.id}`}>
                    {t.trade.reference}
                  </Link>
                  <span className="block text-sm text-muted">
                    {t.trade.product.name}, {t.trade.supplier.name} to {t.trade.buyer.name}
                  </span>
                </td>
                <td>
                  {Date.parse(t.deadline) < Date.now() ? <span className="text-bad">Passed on {date(t.deadline)}</span> : date(t.deadline)}
                </td>
                <td>{t.ready ? <Badge tone="warn">Ready for you</Badge> : <Badge>Waiting for earlier steps</Badge>}</td>
              </tr>
            ))}
          </Table>
        )
      }
    </QueryState>
  );
}
