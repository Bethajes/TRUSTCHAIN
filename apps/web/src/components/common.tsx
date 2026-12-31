'use client';
import { BadgeCheck, Check, Copy, ExternalLink, Star } from 'lucide-react';
import { useState } from 'react';
import type { Reputation, VerificationStatus } from '@/lib/api';
import { shortHex } from '@/lib/format';
import { useAppConfig } from '@/lib/hooks';
import { explorerTx } from '@/lib/wagmi';
import { Badge, Stat } from './ui';

export function Hash({ value, tx }: { value: string; tx?: boolean }) {
  const [copied, setCopied] = useState(false);
  const { data: config } = useAppConfig();
  const href = tx && config ? explorerTx(config.chainId, value) : null;
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[13px]">
      <span title={value}>{shortHex(value)}</span>
      <button
        type="button"
        className="rounded p-1 text-muted hover:text-ink"
        aria-label={`Copy ${shortHex(value)}`}
        onClick={() =>
          navigator.clipboard.writeText(value).then(
            () => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            },
            () => undefined,
          )
        }
      >
        {copied ? <Check className="size-3.5 text-good" /> : <Copy className="size-3.5" />}
      </button>
      {href && (
        <a href={href} target="_blank" rel="noreferrer" className="p-1 text-muted hover:text-ink" aria-label="Open in block explorer">
          <ExternalLink className="size-3.5" />
        </a>
      )}
    </span>
  );
}

export const VerifiedBadge = ({ status }: { status: VerificationStatus }) =>
  status === 'VERIFIED' ? (
    <Badge tone="gold">
      <BadgeCheck className="size-3.5" aria-hidden />
      Verified business
    </Badge>
  ) : (
    <Badge>Not verified</Badge>
  );

export function Rating({ reputation }: { reputation: Reputation }) {
  if (reputation.averageRating === null) return <span className="text-sm text-muted">No ratings yet</span>;
  return (
    <span className="inline-flex items-center gap-1 text-sm">
      <Star className="size-4 fill-gold text-gold" aria-hidden />
      {reputation.averageRating.toFixed(1)} <span className="text-muted">({reputation.ratingCount})</span>
    </span>
  );
}

export function ReputationStats({ reputation: r }: { reputation: Reputation }) {
  return (
    <div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Completed trades" value={r.completed} />
        <Stat label="Refunded" value={r.refunded} />
        <Stat label="Settled early or by dispute" value={r.settled} />
        <Stat label="Different partners" value={r.uniqueCounterparties} />
      </div>
      <p className="mt-3 text-[13px] text-muted">
        Counted from closed escrows on-chain. Many trades with few partners can mean that a business trades with itself.
      </p>
    </div>
  );
}
