'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { DisputeTable } from '@/components/dispute-table';
import { TaskList, useTasks } from '@/components/tasks';
import { TradeTable } from '@/components/trade/trade-table';
import { Card, EmptyState, LinkButton, PageHeader, QueryState, Stat, Tabs } from '@/components/ui';
import { api, query, type Me, type Page, type TradeListItem } from '@/lib/api';
import { money } from '@/lib/format';
import { useAppConfig, useMe } from '@/lib/hooks';

interface Mine {
  byStatus: Record<string, number>;
  buyer: { locked: string; paid: string; refunded: string };
  supplier: { locked: string; earned: string; fees: string };
}
type View = 'buyer' | 'supplier' | 'verifier' | 'arbitrator' | 'admin';

function views(me: Me): { value: View; label: string }[] {
  const type = me.business?.type;
  const all: [boolean, View, string][] = [
    [type === 'BUYER' || type === 'BOTH', 'buyer', 'Buying'],
    [type === 'SUPPLIER' || type === 'BOTH', 'supplier', 'Selling'],
    [me.roles.includes('VERIFIER_ROLE'), 'verifier', 'Inspections'],
    [me.roles.includes('ARBITRATOR_ROLE'), 'arbitrator', 'Arbitration'],
    [me.roles.includes('DEFAULT_ADMIN_ROLE'), 'admin', 'Administration'],
  ];
  return all.filter(([show]) => show).map(([, value, label]) => ({ value, label }));
}

function RecentTrades({ role }: { role: 'BUYER' | 'SUPPLIER' }) {
  const trades = useQuery({
    queryKey: ['trades', role],
    queryFn: () => api.get<Page<TradeListItem>>(`/trades${query({ role, pageSize: 6 })}`),
    refetchInterval: 15_000,
  });
  return (
    <Card
      title="Recent trades"
      action={
        <LinkButton href="/trades" variant="ghost" small>
          All trades
        </LinkButton>
      }
    >
      <QueryState query={trades}>
        {(d) =>
          d.total === 0 ? (
            <EmptyState
              title="No trades yet"
              action={
                role === 'BUYER' ? (
                  <LinkButton href="/discover">Find products</LinkButton>
                ) : (
                  <LinkButton href="/listings">Add a listing</LinkButton>
                )
              }
            >
              {role === 'BUYER' ? 'Request a product to start your first trade.' : 'Buyers can request a trade once you have a listing.'}
            </EmptyState>
          ) : (
            <TradeTable trades={d.items} />
          )
        }
      </QueryState>
    </Card>
  );
}

function Trading({ side }: { side: 'buyer' | 'supplier' }) {
  const { data: config } = useAppConfig();
  const mine = useQuery({ queryKey: ['analytics', 'me'], queryFn: () => api.get<Mine>('/analytics/me') });
  const balance = useQuery({
    queryKey: ['balance'],
    queryFn: () => api.get<{ claimable: string }>('/escrow/balance'),
    refetchInterval: 15_000,
  });
  const tasks = useTasks();
  const m = mine.data;
  return (
    <div className="space-y-6">
      {config && m && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Locked in escrow" accent value={money(m[side].locked, config.token)} />
          {side === 'buyer' ? (
            <>
              <Stat label="Paid to suppliers" value={money(m.buyer.paid, config.token)} />
              <Stat label="Returned to you" value={money(m.buyer.refunded, config.token)} />
            </>
          ) : (
            <>
              <Stat
                label="Earned"
                value={money(m.supplier.earned, config.token)}
                hint={`Before ${money(m.supplier.fees, config.token)} fees`}
              />
              <Stat label="Active trades" value={(m.byStatus.ACTIVE ?? 0) + (m.byStatus.DISPUTED ?? 0)} />
            </>
          )}
          <Stat
            label="Ready to withdraw"
            value={money(balance.data?.claimable ?? '0', config.token)}
            hint={
              balance.data && balance.data.claimable !== '0' ? (
                <LinkButton href="/wallet" variant="secondary" small>
                  Withdraw
                </LinkButton>
              ) : undefined
            }
          />
        </div>
      )}
      {!!tasks.data?.length && (
        <Card title="Milestones you confirm">
          <TaskList />
        </Card>
      )}
      <RecentTrades role={side === 'buyer' ? 'BUYER' : 'SUPPLIER'} />
    </div>
  );
}

export default function Dashboard() {
  const { data: me } = useMe();
  const [chosen, setChosen] = useState<View>();
  if (!me) return null;
  const available = views(me);
  const view = chosen ?? available[0]?.value;
  return (
    <>
      <PageHeader
        title={`Welcome, ${me.business?.name ?? me.displayName ?? 'new member'}`}
        action={
          view === 'supplier' ? (
            <LinkButton href="/listings">Add a listing</LinkButton>
          ) : view === 'buyer' ? (
            <LinkButton href="/discover">Find products</LinkButton>
          ) : undefined
        }
      />
      {!view && (
        <EmptyState
          title="Set up your business to start trading"
          action={<LinkButton href="/onboarding">Create business profile</LinkButton>}
        >
          Partners see your profile when you request or offer a trade.
        </EmptyState>
      )}
      {available.length > 1 && <Tabs value={view!} onChange={setChosen} items={available} />}
      {view === 'buyer' && <Trading side="buyer" />}
      {view === 'supplier' && <Trading side="supplier" />}
      {view === 'verifier' && (
        <Card title="Assigned inspections">
          <TaskList />
        </Card>
      )}
      {view === 'arbitrator' && (
        <Card title="Disputes assigned to you">
          <DisputeTable scope="assigned" empty="No disputes are assigned to you" />
        </Card>
      )}
      {view === 'admin' && (
        <Card title="Administration">
          <p className="mb-4 text-muted">Review businesses, check contract health and assign arbitrators.</p>
          <LinkButton href="/admin">Open administration</LinkButton>
        </Card>
      )}
    </>
  );
}
