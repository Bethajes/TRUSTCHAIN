'use client';
import { productRegistryAbi, toCode } from '@trustchain/shared';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { isAddress, keccak256, toHex } from 'viem';
import { ProvenanceRecord } from '@/components/provenance';
import { Button, Card, Dialog, Field, Input, LinkButton, PageHeader, QueryState, Select } from '@/components/ui';
import { api, uploadFile, type BatchDetail } from '@/lib/api';
import { same } from '@/lib/format';
import { useAction, useAppConfig, useMe, useSend } from '@/lib/hooks';
import { DOC_TYPES } from '@/lib/options';

function QrCard({ batch }: { batch: BatchDetail }) {
  const [src, setSrc] = useState('');
  const path = `/verify/${batch.batchId}`;
  useEffect(() => {
    void QRCode.toDataURL(`${window.location.origin}${path}`, { width: 640, margin: 2, errorCorrectionLevel: 'M' }).then(setSrc);
  }, [path]);
  return (
    <Card title="QR code">
      {src && <img src={src} alt={`QR code for batch ${batch.batchRef}`} className="mx-auto w-full max-w-60 rounded-lg" />}
      <div className="mt-4 flex flex-wrap gap-2">
        <a
          href={src}
          download={`trustchain-${batch.batchRef.replace(/[^A-Za-z0-9-]/g, '_')}.png`}
          className="inline-flex min-h-9 items-center rounded-lg border border-line bg-raised px-3 text-sm font-medium"
        >
          Download
        </a>
        <LinkButton href={path} variant="ghost" small>
          Open public page
        </LinkButton>
      </div>
    </Card>
  );
}

type Mode = 'document' | 'inspection' | 'custody' | 'recall' | null;

function Actions({ batch: b }: { batch: BatchDetail }) {
  const { data: me } = useMe();
  const { data: config } = useAppConfig();
  const send = useSend();
  const { busy, run } = useAction();
  const [mode, setMode] = useState<Mode>(null);
  const [file, setFile] = useState<File>();
  const [docType, setDocType] = useState('ORIGIN_CERT');
  const [passed, setPassed] = useState('yes');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  if (!me || !config || b.status !== 'ACTIVE') return null;
  const supplier = same(b.supplier, me.address);
  const holder = same(b.custodian, me.address);
  const verifier = me.roles.includes('VERIFIER_ROLE');
  const call = (label: string, functionName: string, args: unknown[]) =>
    run(async () => {
      await send({ label, address: config.productRegistry, abi: productRegistryAbi, functionName, args: [b.batchId, ...args] });
      setMode(null);
      setFile(undefined);
    });
  const withFile = (label: string, functionName: string, args: (hash: string, uri: string) => unknown[]) =>
    run(async () => {
      const stored = await uploadFile(file!, 'PUBLIC');
      await send({
        label,
        address: config.productRegistry,
        abi: productRegistryAbi,
        functionName,
        args: [b.batchId, ...args(stored.contentHash, `ipfs://${stored.cid}`)],
      });
      setMode(null);
      setFile(undefined);
    });
  const canAdd = supplier || holder || verifier;
  if (!canAdd && !same(b.offeredTo, me.address)) return null;
  const fileField = (
    <Field label="Document" hint="It is published on IPFS for everyone and cannot be withdrawn.">
      {(id) => <Input id={id} type="file" required className="py-2" onChange={(e) => setFile(e.target.files?.[0])} />}
    </Field>
  );
  return (
    <Card title="Update this record">
      <div className="flex flex-col gap-2">
        {same(b.offeredTo, me.address) && (
          <Button busy={busy} onClick={() => call('Accept custody', 'acceptCustody', [keccak256(toHex('accepted'))])}>
            Accept custody
          </Button>
        )}
        {canAdd && (
          <Button variant="secondary" onClick={() => setMode('document')}>
            Add document
          </Button>
        )}
        {verifier && !supplier && (
          <Button variant="secondary" onClick={() => setMode('inspection')}>
            Record inspection
          </Button>
        )}
        {holder && (
          <Button variant="secondary" onClick={() => setMode('custody')}>
            Hand over goods
          </Button>
        )}
        {supplier && (
          <Button variant="danger" onClick={() => setMode('recall')}>
            Recall batch
          </Button>
        )}
      </div>
      <Dialog open={mode === 'document'} onOpenChange={() => setMode(null)} title="Add document">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void withFile('Add document', 'addDocument', (h, u) => [h, toCode(docType), u]);
          }}
        >
          <Field label="Type">
            {(id) => (
              <Select id={id} value={docType} onChange={(e) => setDocType(e.target.value)}>
                {Object.entries(DOC_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {fileField}
          <Button type="submit" busy={busy} disabled={!file}>
            Publish document
          </Button>
        </form>
      </Dialog>
      <Dialog
        open={mode === 'inspection'}
        onOpenChange={() => setMode(null)}
        title="Record inspection"
        description="Your wallet is shown as the inspector."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void withFile('Record inspection', 'attestInspection', (h, u) => [passed === 'yes', h, u]);
          }}
        >
          <Field label="Result">
            {(id) => (
              <Select id={id} value={passed} onChange={(e) => setPassed(e.target.value)}>
                <option value="yes">Passed</option>
                <option value="no">Failed</option>
              </Select>
            )}
          </Field>
          {fileField}
          <Button type="submit" busy={busy} disabled={!file}>
            Record inspection
          </Button>
        </form>
      </Dialog>
      <Dialog
        open={mode === 'custody'}
        onOpenChange={() => setMode(null)}
        title="Hand over goods"
        description="The receiver must accept before the record changes."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void call('Offer custody', 'offerCustody', [to]);
          }}
        >
          <Field label="Wallet address of the receiver" error={to && !isAddress(to) ? 'Enter a valid wallet address.' : undefined}>
            {(id) => <Input id={id} value={to} onChange={(e) => setTo(e.target.value.trim())} />}
          </Field>
          <Button type="submit" busy={busy} disabled={!isAddress(to)}>
            Offer hand-over
          </Button>
        </form>
      </Dialog>
      <Dialog
        open={mode === 'recall'}
        onOpenChange={() => setMode(null)}
        title="Recall this batch?"
        description="Everyone who scans the QR code sees the recall. It cannot be undone."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void call('Recall batch', 'recallBatch', [keccak256(toHex(reason))]);
          }}
        >
          <Field label="Reason" hint="Only a fingerprint of this text is recorded.">
            {(id) => <Input id={id} required value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          <Button type="submit" variant="danger" busy={busy}>
            Recall batch
          </Button>
        </form>
      </Dialog>
    </Card>
  );
}

export default function BatchPage() {
  const { id } = useParams<{ id: string }>();
  const batch = useQuery({
    queryKey: ['batch', id],
    queryFn: () => api.get<BatchDetail>(`/verification/batches/${id}`),
    refetchInterval: 10_000,
  });
  return (
    <>
      <PageHeader title="Batch record" />
      <QueryState query={batch}>
        {(b) => (
          <div className="grid gap-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_300px]">
            <ProvenanceRecord batch={b} />
            <div className="space-y-6">
              <QrCard batch={b} />
              <Actions batch={b} />
            </div>
          </div>
        )}
      </QueryState>
    </>
  );
}
