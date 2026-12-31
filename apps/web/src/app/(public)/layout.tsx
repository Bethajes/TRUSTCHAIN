import type { ReactNode } from 'react';
import { PublicHeader } from '@/components/public-header';

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <PublicHeader />
      {children}
      <footer className="mt-16 border-t border-line">
        <p className="mx-auto max-w-6xl px-4 py-6 text-sm text-muted sm:px-6">
          TrustChain runs on test networks only. Its contracts have not had an independent security audit. Do not use it with real funds.
        </p>
      </footer>
    </>
  );
}
