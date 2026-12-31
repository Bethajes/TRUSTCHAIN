'use client';
import { useMe } from '@/lib/hooks';
import { Logo } from './logo';
import { LinkButton } from './ui';

export function PublicHeader() {
  const { data: me } = useMe();
  return (
    <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
      <Logo />
      <nav aria-label="Main" className="flex flex-wrap items-center gap-1">
        <LinkButton href="/discover" variant="ghost" small>
          Products
        </LinkButton>
        <LinkButton href="/verify" variant="ghost" small>
          Verify a batch
        </LinkButton>
        <LinkButton href={me ? '/dashboard' : '/login'} small>
          {me ? 'Dashboard' : 'Sign in'}
        </LinkButton>
      </nav>
    </header>
  );
}
