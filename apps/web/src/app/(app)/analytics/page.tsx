'use client';
import { useQuery } from '@tanstack/react-query';
import { Bars, Card, EmptyState, PageHeader, QueryState } from '@/components/ui';
import { api } from '@/lib/api';
import { label, money } from '@/lib/format';
import { useAppConfig } from '@/lib/hooks';

interface Data {
  byStatus: Record<string, number>;
  monthly: { month: string; trades: string; volume: string }[];
}

export default function Analytics() {
  const { data: config } = useAppConfig();
  const mine = useQuery({ queryKey: ['analytics', 'me'], queryFn: () => api.get<Data>('/analytics/me') });
  return (
    <>
      <PageHeader title="Analytics" description="Your trades as buyer and supplier." />
      <QueryState query={mine}>
        {(d) =>
          Object.keys(d.byStatus).length === 0 ? (
            <EmptyState title="Nothing to show yet">Figures appear with your first trade.</EmptyState>
          ) : (
            <div className="grid items-start gap-6 lg:grid-cols-2">
              <Card title="Funded volume by month">
                {d.monthly.length === 0 || !config ? (
                  <p className="text-muted">No funded trades in the last 12 months.</p>
                ) : (
                  <Bars
                    data={d.monthly.map((m) => ({
                      label: new Date(m.month).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
                      value: Number(m.volume),
                      text: `${money(m.volume, config.token)} in ${m.trades} ${m.trades === '1' ? 'trade' : 'trades'}`,
                    }))}
                  />
                )}
              </Card>
              <Card title="Trades by status">
                <Bars
                  data={Object.entries(d.byStatus)
                    .sort((a, b) => b[1] - a[1])
                    .map(([s, n]) => ({ label: label(s), value: n, text: String(n) }))}
                />
              </Card>
            </div>
          )
        }
      </QueryState>
    </>
  );
}
