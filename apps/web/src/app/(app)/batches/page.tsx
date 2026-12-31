'use client';
import { productRegistryAbi, toCode } from '@trustchain/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { zeroHash } from 'viem';
import {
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
  StatusBadge,
  Table,
  Tabs,
  Textarea,
} from '@/components/ui';
import { api, query, uploadFile, type Batch, type Page, type Product, type Trade } from '@/lib/api';
import { date } from '@/lib/format';
import { useAction, useAppConfig, useMe, useSend } from '@/lib/hooks';

function BatchForm({ tradeId, onDone }: { tradeId: string | null; onDone: () => void }) {
  const { data: config } = useAppConfig();
  const send = useSend();
  const { busy, run } = useAction();
  const trade = useQuery({ queryKey: ['trade', tradeId], queryFn: () => api.get<Trade>(`/trades/${tradeId}`), enabled: !!tradeId });
  const products = useQuery({
    queryKey: ['products', 'mine', 'all'],
    queryFn: () => api.get<Page<Product>>('/products?mine=true&pageSize=100'),
  });
  const [productId, setProductId] = useState('');
  const [ref, setRef] = useState('');
  const [harvest, setHarvest] = useState('');
  const [notes, setNotes] = useState('');
  const product = products.data?.items.find((p) => p.id === (productId || trade.data?.product.id));
  if (products.data?.total === 0) return <p className="text-muted">Add a product listing first.</p>;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!product || !config) return;
        void run(async () => {
          const metadata = {
            schema: 'trustchain-batch-v1',
            batchRef: ref,
            product: product.name,
            productCode: product.productCode,
            category: product.category,
            origin: product.origin,
            originCode: product.originCode,
            grade: product.grade,
            harvest: harvest || null,
            notes: notes || null,
          };
          const file = await uploadFile(
            new File([JSON.stringify(metadata, null, 2)], `batch-${ref.replace(/[^A-Za-z0-9-]/g, '_')}.json`),
            'PUBLIC',
          );
          await send({
            label: 'Register batch',
            address: config.productRegistry,
            abi: productRegistryAbi,
            functionName: 'registerBatch',
            args: [
              ref,
              trade.data?.agreementId ?? zeroHash,
              toCode(product.productCode),
              toCode(product.originCode),
              file.contentHash,
              `ipfs://${file.cid}`,
            ],
            tradeId: tradeId ?? undefined,
          });
          onDone();
        });
      }}
    >
      {trade.data && <p className="rounded-lg bg-raised p-3 text-[15px]">For trade {trade.data.reference}</p>}
      <Field label="Product">
        {(id) => (
          <Select id={id} required value={product?.id ?? ''} onChange={(e) => setProductId(e.target.value)}>
            <option value="" disabled>
              Choose
            </option>
            {products.data?.items.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Batch reference" hint="Your own lot number. It must be new.">
        {(id) => <Input id={id} required maxLength={60} value={ref} onChange={(e) => setRef(e.target.value)} />}
      </Field>
      <Field label="Harvest or production period">
        {(id) => <Input id={id} maxLength={80} value={harvest} onChange={(e) => setHarvest(e.target.value)} />}
      </Field>
      <Field label="Notes">
        {(id) => <Textarea id={id} rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />}
      </Field>
      <p className="text-sm text-warn">Everything here becomes public and permanent. Leave out personal data and prices.</p>
      <Button type="submit" busy={busy} disabled={!product || !ref.trim()}>
        Register on-chain
      </Button>
    </form>
  );
}

function Batches() {
  const tradeId = useSearchParams().get('trade');
  const { data: me } = useMe();
  const supplier = me?.business?.type === 'SUPPLIER' || me?.business?.type === 'BOTH';
  const [scope, setScope] = useState<'mine' | 'custody' | 'all'>(supplier ? 'mine' : 'all');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(!!tradeId);
  const client = useQueryClient();
  const batches = useQuery({
    queryKey: ['batches', scope, page],
    queryFn: () => api.get<Page<Batch>>(`/verification/batches${query({ scope, page })}`),
    refetchInterval: 10_000,
  });
  return (
    <>
      <PageHeader
        title="Batches"
        description="Provenance records with a QR code for each lot of goods."
        action={supplier && <Button onClick={() => setOpen(true)}>Register batch</Button>}
      />
      <Tabs
        value={scope}
        onChange={(v) => {
          setScope(v);
          setPage(1);
        }}
        items={[
          ...(supplier ? [{ value: 'mine' as const, label: 'Registered by you' }] : []),
          { value: 'custody', label: 'In your hands' },
          { value: 'all', label: 'All batches' },
        ]}
      />
      <QueryState query={batches}>
        {(data) =>
          data.total === 0 ? (
            <EmptyState title="No batches here">
              {scope === 'custody' ? 'Batches handed over to your wallet appear here.' : 'Register a batch to create its public record.'}
            </EmptyState>
          ) : (
            <Card>
              <Table head={['Reference', 'Product', 'Origin', 'Registered', 'State']}>
                {data.items.map((b) => (
                  <tr key={b.batchId}>
                    <td>
                      <Link className="font-medium text-[#93bbfd] hover:underline" href={`/batches/${b.batchId}`}>
                        {b.batchRef}
                      </Link>
                    </td>
                    <td>{b.productCode}</td>
                    <td>{b.originCode}</td>
                    <td>{date(b.createdAt)}</td>
                    <td>
                      <StatusBadge status={b.status} />
                    </td>
                  </tr>
                ))}
              </Table>
              <Pagination {...data} onChange={setPage} />
            </Card>
          )
        }
      </QueryState>
      <Dialog open={open} onOpenChange={setOpen} title="Register batch">
        <BatchForm
          tradeId={tradeId}
          onDone={() => {
            setOpen(false);
            void client.invalidateQueries({ queryKey: ['batches'] });
          }}
        />
      </Dialog>
    </>
  );
}

export default function BatchesPage() {
  return (
    <Suspense>
      <Batches />
    </Suspense>
  );
}
