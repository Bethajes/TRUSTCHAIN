'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { DisputePanel } from '@/components/trade/dispute-panel';
import { EscrowPanel, RatingPanel } from '@/components/trade/escrow-panel';
import { Milestones } from '@/components/trade/milestones';
import { Negotiation, Signing } from '@/components/trade/negotiation';
import { ShipmentPanel } from '@/components/trade/shipment-panel';
import { TermsView } from '@/components/trade/terms-view';
import { Hash } from '@/components/common';
import { Card, Input, LinkButton, PageHeader, QueryState, StatusBadge } from '@/components/ui';
import { api, uploadFile, type Batch, type Trade } from '@/lib/api';
import { date, number } from '@/lib/format';
import { useAction, useMe } from '@/lib/hooks';

const ENDED = ['COMPLETED', 'REFUNDED', 'SETTLED', 'CANCELLED', 'DECLINED'];

function Documents({ trade }: { trade: Trade }) {
  const { busy, run } = useAction();
  const client = useQueryClient();
  return (
    <Card title="Private documents">
      {trade.files.length === 0 ? (
        <p className="text-muted">No documents yet.</p>
      ) : (
        <ul className="mb-4 max-h-64 space-y-2 overflow-y-auto">
          {trade.files.map((f) => (
            <li key={f.id} className="flex items-baseline justify-between gap-3">
              <a className="min-w-0 truncate text-[#93bbfd] underline underline-offset-4" href={`/api/v1/files/${f.id}`}>
                {f.name}
              </a>
              <span className="whitespace-nowrap text-sm text-muted">{date(f.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
      <label className="mt-4 block text-sm text-muted">
        {busy ? 'Uploading' : 'Share a document with the parties of this trade'}
        <Input
          type="file"
          className="mt-1 py-2"
          disabled={busy}
          onChange={(e) => {
            const input = e.target;
            const file = input.files?.[0];
            if (file)
              void run(async () => {
                await uploadFile(file, 'PRIVATE', trade.id);
                input.value = '';
                await client.invalidateQueries({ queryKey: ['trade', trade.id] });
              }, 'Document shared');
          }}
        />
      </label>
    </Card>
  );
}

export default function TradePage() {
  const { id } = useParams<{ id: string }>();
  const { data: me } = useMe();
  const trade = useQuery({
    queryKey: ['trade', id],
    queryFn: () => api.get<Trade>(`/trades/${id}`),
    refetchInterval: (q) => (q.state.data && ENDED.includes(q.state.data.status) ? 30_000 : 5000),
  });
  const batches = useQuery({
    queryKey: ['batches', 'mine'],
    queryFn: () => api.get<{ items: Batch[] }>('/verification/batches?pageSize=100'),
    enabled: !!trade.data?.myRoles.includes('SUPPLIER'),
  });
  if (!me) return null;
  return (
    <QueryState query={trade}>
      {(t) => {
        const negotiating = ['REQUESTED', 'NEGOTIATING', 'CANCELLED', 'DECLINED'].includes(t.status) && !t.escrow;
        const signing = t.status === 'AWAITING_SIGNATURES' || t.status === 'SIGNED';
        const accepted = t.offers.find((o) => o.status === 'ACCEPTED');
        const principal = t.myRoles.some((r) => r === 'BUYER' || r === 'SUPPLIER');
        const linked = batches.data?.items.filter((b) => b.agreementId === t.agreementId) ?? [];
        return (
          <>
            <PageHeader
              title={
                <span className="flex flex-wrap items-center gap-3">
                  {t.reference}
                  <StatusBadge status={t.status} />
                </span>
              }
              description={
                <>
                  {number(t.quantity)} {t.unit} of{' '}
                  <Link className="underline underline-offset-4" href={`/products/${t.product.id}`}>
                    {t.product.name}
                  </Link>
                  , from{' '}
                  <Link className="underline underline-offset-4" href={`/businesses/${t.supplier.id}`}>
                    {t.supplier.name}
                  </Link>{' '}
                  to{' '}
                  <Link className="underline underline-offset-4" href={`/businesses/${t.buyer.id}`}>
                    {t.buyer.name}
                  </Link>
                </>
              }
            />
            {t.pendingEvents.length > 0 && (
              <p role="status" className="mb-5 flex items-center gap-2 rounded-lg bg-brand/10 px-4 py-3 text-[15px]">
                <Loader2 className="size-4 animate-spin" aria-hidden />A change is on the blockchain and waiting for more confirmations.
              </p>
            )}
            {negotiating ? (
              <Negotiation trade={t} me={me} />
            ) : (
              <div className="grid gap-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_360px]">
                <div className="min-w-0 space-y-6">
                  {signing && <Signing key={t.agreementId} trade={t} me={me} />}
                  <DisputePanel trade={t} me={me} />
                  {!signing && <Milestones trade={t} me={me} />}
                  {['ACTIVE', 'DISPUTED', 'COMPLETED', 'REFUNDED', 'SETTLED'].includes(t.status) && <ShipmentPanel trade={t} />}
                  {accepted && (
                    <Card title="Agreed terms" action={t.agreementId && <Hash value={t.agreementId} />}>
                      <TermsView trade={t} offer={accepted} />
                    </Card>
                  )}
                </div>
                <div className="space-y-6">
                  {t.escrow && <EscrowPanel trade={t} me={me} />}
                  {principal && ['COMPLETED', 'REFUNDED', 'SETTLED'].includes(t.status) && <RatingPanel trade={t} />}
                  {t.myRoles.includes('SUPPLIER') && t.escrow && (
                    <Card title="Product batches">
                      {linked.map((b) => (
                        <p key={b.batchId} className="mb-2">
                          <Link className="text-[#93bbfd] underline underline-offset-4" href={`/batches/${b.batchId}`}>
                            {b.batchRef}
                          </Link>
                        </p>
                      ))}
                      <p className="mb-4 text-[15px] text-muted">Give the buyer a QR code that shows origin, documents and inspections.</p>
                      <LinkButton variant="secondary" small href={`/batches?trade=${t.id}`}>
                        Register a batch
                      </LinkButton>
                    </Card>
                  )}
                  {t.myRoles.length > 0 && <Documents trade={t} />}
                </div>
              </div>
            )}
          </>
        );
      }}
    </QueryState>
  );
}
