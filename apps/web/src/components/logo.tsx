import Link from 'next/link';

export function Logo({ href = '/' }: { href?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight">
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
        <rect width="32" height="32" rx="7" fill="#2563eb" />
        <path d="M9 11h14M16 11v12" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="23" cy="22" r="3" fill="#d9b45b" />
      </svg>
      TrustChain
    </Link>
  );
}
