'use client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { TradeTable } from '@/components/trade/trade-table';
import { Card, EmptyState, Field, LinkButton, PageHeader, Pagination, QueryState, Select } from '@/components/ui';
import { api, query, type Page, type TradeListItem } from '@/lib/api';
import { label } from '@/lib/format';

const STATUSES = [
  'REQUESTED',
  'NEGOTIATING',
  'AWAITING_SIGNATURES',
  'SIGNED',
  'AWAITING_FUNDING',
  'ACTIVE',
  'DISPUTED',
  'COMPLETED',
  'REFUNDED',
  'SETTLED',
  'CANCELLED',
  'DECLINED',
];

export default function TradesPage() {
  const [filter, setFilter] = useState({ role: '', status: '', page: 1 });
  const trades = useQuery({
    queryKey: ['trades', filter],
    queryFn: () => api.get<Page<TradeListItem>>(`/trades${query(filter)}`),
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
  });
  return (
    <>
      <PageHeader title="Trades" action={<LinkButton href="/discover">Find products</LinkButton>} />
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <Field label="Your role">
          {(id) => (
            <Select id={id} value={filter.role} onChange={(e) => setFilter({ ...filter, role: e.target.value, page: 1 })}>
              <option value="">Any</option>
              <option value="BUYER">Buyer</option>
              <option value="SUPPLIER">Supplier</option>
              <option value="ATTESTOR">Verifier</option>
              <option value="ARBITRATOR">Arbitrator</option>
            </Select>
          )}
        </Field>
        <Field label="Status">
          {(id) => (
            <Select id={id} value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value, page: 1 })}>
              <option value="">Any</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <QueryState query={trades}>
        {(data) =>
          data.total === 0 ? (
            <EmptyState title="No trades here yet">Trades start when a buyer requests a product.</EmptyState>
          ) : (
            <Card>
              <TradeTable trades={data.items} />
              <Pagination {...data} onChange={(page) => setFilter({ ...filter, page })} />
            </Card>
          )
        }
      </QueryState>
    </>
  );
}
