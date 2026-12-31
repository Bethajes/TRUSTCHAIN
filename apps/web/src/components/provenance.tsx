'use client';
import { CheckCircle2, FileSearch, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { keccak256 } from 'viem';
import type { BatchDetail } from '@/lib/api';
import { dateTime, ipfsLink } from '@/lib/format';
import { DOC_TYPES } from '@/lib/options';
import { Hash } from './common';
import { Badge, Card, DefinitionList, StatusBadge } from './ui';

function Person({ address, names }: { address: string; names: BatchDetail['names'] }) {
  const known = names[address];
  return known ? (
    <Link className="underline decoration-line underline-offset-4 hover:decoration-ink" href={`/businesses/${known.id}`}>
      {known.name}
    </Link>
  ) : (
    <Hash value={address} />
  );
}

/** Hashes a file in the browser and compares it with the recorded documents. The file is never uploaded. */
export function DocumentCheck({ batch }: { batch: BatchDetail }) {
  const [result, setResult] = useState<{ name: string; match: BatchDetail['documents'][number] | null }>();
  const check = async (file: File | undefined) => {
    if (!file) return;
    const hash = keccak256(new Uint8Array(await file.arrayBuffer()));
    setResult({ name: file.name, match: batch.documents.find((d) => d.docHash === hash) ?? null });
  };
  return (
    <Card title="Check a document you received">
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-line px-4 py-8 text-center hover:border-brand focus-within:border-brand">
        <FileSearch className="size-7 text-brand" aria-hidden />
        <span className="font-medium">Choose a file to compare</span>
        <span className="text-sm text-muted">It stays on your device. Only its fingerprint is compared.</span>
        <input type="file" className="sr-only" onChange={(e) => void check(e.target.files?.[0])} />
      </label>
      {result && (
        <div role="status" className={`mt-4 flex gap-3 rounded-xl p-4 ${result.match ? 'bg-good/10' : 'bg-bad/10'}`}>
          {result.match ? <CheckCircle2 className="size-5 shrink-0 text-good" /> : <XCircle className="size-5 shrink-0 text-bad" />}
          <p className="min-w-0 break-words">
            {result.match ? (
              <>
                <strong>{result.name}</strong> is identical to the{' '}
                {(DOC_TYPES[result.match.docType as keyof typeof DOC_TYPES] ?? result.match.docType).toLowerCase()} recorded on{' '}
                {dateTime(result.match.addedAt)}.
              </>
            ) : (
              <>
                <strong>{result.name}</strong> matches no document of this batch. It may be a different version, or altered.
              </>
            )}
          </p>
        </div>
      )}
    </Card>
  );
}

export function ProvenanceRecord({ batch: b }: { batch: BatchDetail }) {
  const timeline = [
    { at: b.createdAt, title: 'Batch registered', who: b.supplier, tx: b.txHash, badge: null },
    ...b.inspections.map((i) => ({
      at: i.attestedAt,
      title: i.passed ? 'Inspection passed' : 'Inspection failed',
      who: i.attestor,
      tx: i.txHash,
      badge: i.passed ? 'PASSED' : 'FAILED',
    })),
    ...b.custody.map((c) => ({ at: c.occurredAt, title: 'Custody accepted', who: c.to, tx: c.txHash, badge: null })),
  ].sort((x, y) => x.at.localeCompare(y.at));
  return (
    <div className="space-y-6">
      <Card
        title={`Batch ${b.batchRef}`}
        action={
          <span className="flex flex-wrap gap-2">
            {b.status === 'RECALLED' && <StatusBadge status="RECALLED" />}
            {b.matchesChain === null ? (
              <Badge tone="warn">Blockchain not reachable</Badge>
            ) : b.matchesChain ? (
              <Badge tone="good">Matches the blockchain</Badge>
            ) : (
              <Badge tone="warn">Updating from the blockchain</Badge>
            )}
          </span>
        }
      >
        {b.status === 'RECALLED' && (
          <p role="alert" className="mb-4 rounded-lg bg-bad/10 p-3 text-bad">
            The supplier recalled this batch.
          </p>
        )}
        <DefinitionList
          items={[
            ['Product code', b.productCode],
            ['Origin code', b.originCode],
            ['Supplier', <Person key="s" address={b.supplier} names={b.names} />],
            ['Current holder', <Person key="c" address={b.custodian} names={b.names} />],
            ['Registered', dateTime(b.createdAt)],
            ['Batch id', <Hash key="i" value={b.batchId} />],
          ]}
        />
      </Card>
      <Card title="History">
        <ol className="space-y-4 border-l border-line pl-5">
          {timeline.map((t) => (
            <li key={`${t.tx}${t.title}`} className="relative">
              <span className="absolute -left-[25px] top-2 size-2.5 rounded-full bg-brand" aria-hidden />
              <p className="flex flex-wrap items-center gap-2 font-medium">
                {t.title}
                {t.badge && <StatusBadge status={t.badge} />}
              </p>
              <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
                by <Person address={t.who} names={b.names} /> on {dateTime(t.at)} <Hash value={t.tx} tx />
              </p>
            </li>
          ))}
        </ol>
      </Card>
      <Card title="Documents">
        {b.documents.length === 0 ? (
          <p className="text-muted">No documents are recorded for this batch.</p>
        ) : (
          <ul className="divide-y divide-line">
            {b.documents.map((d) => {
              const href = ipfsLink(d.uri);
              return (
                <li key={d.docHash} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                  <span className="min-w-0">
                    <span className="block font-medium">{DOC_TYPES[d.docType as keyof typeof DOC_TYPES] ?? d.docType}</span>
                    <span className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
                      added by <Person address={d.addedBy} names={b.names} /> on {dateTime(d.addedAt)}
                    </span>
                  </span>
                  {href && (
                    <a className="text-[15px] text-[#93bbfd] underline underline-offset-4" href={href}>
                      Download
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
