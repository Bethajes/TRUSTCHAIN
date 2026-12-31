'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Rating, ReputationStats, VerifiedBadge } from '@/components/common';
import { Badge, Button, Card, DefinitionList, Field, Input, LinkButton, QueryState, Textarea } from '@/components/ui';
import { api, type Product } from '@/lib/api';
import { countryName, label, lineTotal, money, number, same } from '@/lib/format';
import { useAction, useAppConfig, useMe } from '@/lib/hooks';

function RequestForm({ product: p }: { product: Product }) {
  const { data: me } = useMe();
  const { data: config } = useAppConfig();
  const [quantity, setQuantity] = useState(p.minQuantity);
  const [message, setMessage] = useState('');
  const { busy, run } = useAction();
  const router = useRouter();
  const key = useRef<string>(undefined);
  if (me === undefined || !config) return null;
  if (!me)
    return (
      <LinkButton href={`/login?next=/products/${p.id}`} className="w-full">
        Sign in to request a trade
      </LinkButton>
    );
  if (same(me.address, p.business.owner.address)) return <p className="text-muted">This is your own listing.</p>;
  if (!me.business || !['BUYER', 'BOTH'].includes(me.business.type))
    return (
      <>
        <p className="mb-3 text-muted">You need a buyer business profile to request a trade.</p>
        {!me.business && (
          <LinkButton href="/onboarding" className="w-full">
            Create business profile
          </LinkButton>
        )}
      </>
    );

  const valid = /^\d+(\.\d{1,3})?$/.test(quantity) && Number(quantity) >= Number(p.minQuantity) && Number(quantity) <= Number(p.available);
  const submit = () =>
    run(async () => {
      key.current ??= crypto.randomUUID();
      const trade = await api.post<{ id: string }>('/trades', { productId: p.id, quantity, message }, key.current).finally(() => {
        key.current = undefined;
      });
      router.push(`/trades/${trade.id}`);
    });
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Field
        label={`Quantity (${p.unit})`}
        error={quantity && !valid ? `Enter between ${number(p.minQuantity)} and ${number(p.available)}.` : undefined}
      >
        {(id) => <Input id={id} inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value.trim())} />}
      </Field>
      <Field label="Message to the supplier">
        {(id) => <Textarea id={id} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />}
      </Field>
      <p className="flex justify-between">
        <span className="text-muted">Estimated total</span>
        <span className="font-semibold tabular-nums">{money(lineTotal(p.pricePerUnit, quantity), config.token)}</span>
      </p>
      <Button type="submit" busy={busy} disabled={!valid} className="w-full">
        Request trade
      </Button>
      <p className="text-sm text-muted">No payment yet. You agree on price, inspections and deadlines first.</p>
    </form>
  );
}

export default function ProductPage() {
  const { id } = useParams<{ id: string }>();
  const { data: config } = useAppConfig();
  const product = useQuery({ queryKey: ['product', id], queryFn: () => api.get<Product>(`/products/${id}`) });
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <QueryState query={product}>
        {(p) => (
          <div className="grid gap-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0 space-y-6">
              <div>
                <div className="mb-2 flex flex-wrap gap-2">
                  <Badge>{label(p.category)}</Badge>
                  {!p.active && <Badge tone="warn">No longer listed</Badge>}
                </div>
                <h1 className="text-3xl font-semibold tracking-tight">{p.name}</h1>
                {config && (
                  <p className="mt-2 text-2xl font-semibold tabular-nums text-gold">
                    {money(p.pricePerUnit, config.token)}
                    <span className="text-base font-normal text-muted"> per {p.unit}, indicative</span>
                  </p>
                )}
              </div>
              <Card title="About this product">
                <p className="mb-5 whitespace-pre-line">{p.description}</p>
                <DefinitionList
                  items={[
                    ['Origin', p.origin],
                    ['Grade', p.grade ?? 'Not stated'],
                    ['Minimum order', `${number(p.minQuantity)} ${p.unit}`],
                    ['Available', `${number(p.available)} ${p.unit}`],
                  ]}
                />
              </Card>
              <Card
                title={
                  <Link className="hover:underline" href={`/businesses/${p.business.id}`}>
                    {p.business.name}
                  </Link>
                }
                action={<VerifiedBadge status={p.business.status} />}
              >
                <p className="mb-4 flex flex-wrap gap-4 text-muted">
                  {countryName(p.business.country)}
                  {p.reputation && <Rating reputation={p.reputation} />}
                </p>
                {p.reputation && <ReputationStats reputation={p.reputation} />}
              </Card>
            </div>
            {p.active && (
              <Card title="Request a trade" className="h-fit lg:sticky lg:top-6">
                <RequestForm product={p} />
              </Card>
            )}
          </div>
        )}
      </QueryState>
    </main>
  );
}
