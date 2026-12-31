'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { formatUnits } from 'viem';
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Pagination,
  QueryState,
  Select,
  Table,
  Textarea,
} from '@/components/ui';
import { api, query, type Page, type Product } from '@/lib/api';
import { label, money, number, parseMoney, type Token } from '@/lib/format';
import { useAction, useAppConfig } from '@/lib/hooks';
import { CATEGORIES } from '@/lib/options';

function ProductForm({ product, token, onDone }: { product: Product | null; token: Token; onDone: () => void }) {
  const { busy, run } = useAction();
  const [form, setForm] = useState({
    name: product?.name ?? '',
    category: product?.category ?? 'COFFEE',
    description: product?.description ?? '',
    productCode: product?.productCode ?? '',
    origin: product?.origin ?? '',
    originCode: product?.originCode ?? 'ET-',
    grade: product?.grade ?? '',
    unit: product?.unit ?? 'kg',
    price: product ? formatUnits(BigInt(product.pricePerUnit), token.decimals) : '',
    minQuantity: product?.minQuantity ?? '',
    available: product?.available ?? '',
  });
  const bind = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
  });
  const price = parseMoney(form.price, token);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (price === null) return;
        const { price: _, grade, ...rest } = form;
        const body = { ...rest, ...(grade ? { grade } : {}), pricePerUnit: price.toString() };
        void run(
          async () => {
            await (product ? api.patch(`/products/${product.id}`, body) : api.post('/products', body));
            onDone();
          },
          product ? 'Listing saved' : 'Listing published',
        );
      }}
    >
      <Field label="Product name">
        {(id) => <Input id={id} required maxLength={120} placeholder="Sidama Grade 1 Washed" {...bind('name')} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category">
          {(id) => (
            <Select id={id} {...bind('category')}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {label(c)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Grade">{(id) => <Input id={id} maxLength={60} {...bind('grade')} />}</Field>
        <Field label="Origin">{(id) => <Input id={id} required placeholder="Sidama, Ethiopia" {...bind('origin')} />}</Field>
        <Field label="Origin code" hint="Written on-chain, for example ET-SIDAMA">
          {(id) => <Input id={id} required pattern="[A-Z0-9][A-Z0-9_\-]{0,30}" {...bind('originCode')} />}
        </Field>
        <Field label="Product code" hint="Written on-chain, for example COFFEE-ARABICA">
          {(id) => <Input id={id} required pattern="[A-Z0-9][A-Z0-9_\-]{0,30}" {...bind('productCode')} />}
        </Field>
        <Field label="Unit">
          {(id) => (
            <Select id={id} {...bind('unit')}>
              {['kg', 'quintal', 'tonne', 'bag', 'unit'].map((u) => (
                <option key={u}>{u}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={`Price per ${form.unit} (${token.symbol})`} error={form.price && price === null ? 'Enter a number.' : undefined}>
          {(id) => <Input id={id} required inputMode="decimal" {...bind('price')} />}
        </Field>
        <Field label="Minimum order">{(id) => <Input id={id} required inputMode="decimal" {...bind('minQuantity')} />}</Field>
        <Field label="Available">{(id) => <Input id={id} required inputMode="decimal" {...bind('available')} />}</Field>
      </div>
      <Field label="Description">{(id) => <Textarea id={id} required rows={4} maxLength={4000} {...bind('description')} />}</Field>
      <Button type="submit" busy={busy} disabled={price === null}>
        {product ? 'Save listing' : 'Publish listing'}
      </Button>
    </form>
  );
}

export default function Listings() {
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Product | null | undefined>();
  const { data: config } = useAppConfig();
  const client = useQueryClient();
  const { busy, run } = useAction();
  const products = useQuery({
    queryKey: ['products', 'mine', page],
    queryFn: () => api.get<Page<Product>>(`/products${query({ mine: 'true', page })}`),
  });
  const refresh = () => client.invalidateQueries({ queryKey: ['products'] });
  return (
    <>
      <PageHeader title="My listings" action={<Button onClick={() => setEditing(null)}>Add listing</Button>} />
      <QueryState query={products}>
        {(data) =>
          data.total === 0 ? (
            <EmptyState title="No listings yet" action={<Button onClick={() => setEditing(null)}>Add your first listing</Button>}>
              Buyers can request a trade from a listing.
            </EmptyState>
          ) : (
            <Card>
              <Table head={['Product', 'Price', 'Available', 'State', 'Actions']}>
                {config &&
                  data.items.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <Link className="font-medium text-[#93bbfd] hover:underline" href={`/products/${p.id}`}>
                          {p.name}
                        </Link>
                        <span className="block text-sm text-muted">{p.origin}</span>
                      </td>
                      <td className="tabular-nums">
                        {money(p.pricePerUnit, config.token)} per {p.unit}
                      </td>
                      <td>
                        {number(p.available)} {p.unit}
                      </td>
                      <td>{p.active ? <Badge tone="good">Listed</Badge> : <Badge>Hidden</Badge>}</td>
                      <td>
                        <span className="flex gap-2">
                          <Button small variant="secondary" onClick={() => setEditing(p)}>
                            Edit
                          </Button>
                          <Button
                            small
                            variant="ghost"
                            disabled={busy}
                            onClick={() =>
                              run(
                                async () => {
                                  await api.patch(`/products/${p.id}`, { active: !p.active });
                                  await refresh();
                                },
                                p.active ? 'Listing hidden' : 'Listing published',
                              )
                            }
                          >
                            {p.active ? 'Hide' : 'Publish'}
                          </Button>
                        </span>
                      </td>
                    </tr>
                  ))}
              </Table>
              <Pagination {...data} onChange={setPage} />
            </Card>
          )
        }
      </QueryState>
      <Dialog open={editing !== undefined} onOpenChange={() => setEditing(undefined)} title={editing ? 'Edit listing' : 'Add listing'}>
        {config && editing !== undefined && (
          <ProductForm
            product={editing}
            token={config.token}
            onDone={() => {
              setEditing(undefined);
              void refresh();
            }}
          />
        )}
      </Dialog>
    </>
  );
}
