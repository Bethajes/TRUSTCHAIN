import Link from 'next/link';
import type { Product } from '@/lib/api';
import { countryName, label, money, number, type Token } from '@/lib/format';
import { VerifiedBadge } from './common';
import { Badge } from './ui';

export function ProductCard({ product: p, token }: { product: Product; token: Token }) {
  return (
    <Link
      href={`/products/${p.id}`}
      className="flex flex-col rounded-xl border border-line bg-panel p-5 transition-colors hover:border-brand"
    >
      <span className="flex items-start justify-between gap-3">
        <span className="text-lg font-semibold leading-snug">{p.name}</span>
        <Badge>{label(p.category)}</Badge>
      </span>
      <span className="mt-1 text-sm text-muted">{p.origin}</span>
      <span className="mt-4 text-xl font-semibold tabular-nums">
        {money(p.pricePerUnit, token)}
        <span className="text-sm font-normal text-muted"> per {p.unit}</span>
      </span>
      <span className="text-sm text-muted">
        From {number(p.minQuantity)} {p.unit}, {number(p.available)} available
      </span>
      <span className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-sm">
        <span>
          {p.business.name}, {countryName(p.business.country)}
        </span>
        <VerifiedBadge status={p.business.status} />
      </span>
    </Link>
  );
}
