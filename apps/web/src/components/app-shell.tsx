'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Boxes,
  ChartColumn,
  ClipboardCheck,
  Handshake,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { useAccount } from 'wagmi';
import { api, type Me } from '@/lib/api';
import { cn, same, shortHex } from '@/lib/format';
import { useMe } from '@/lib/hooks';
import { Logo } from './logo';
import { Button, EmptyState, LinkButton, Skeleton } from './ui';
import { WalletButton } from './wallet-button';

const supplies = (me: Me) => me.business?.type === 'SUPPLIER' || me.business?.type === 'BOTH';
const NAV = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/discover', label: 'Products', icon: Search },
  { href: '/trades', label: 'Trades', icon: Handshake },
  { href: '/listings', label: 'My listings', icon: Package, show: supplies },
  { href: '/batches', label: 'Batches', icon: Boxes },
  { href: '/inspections', label: 'Inspections', icon: ClipboardCheck, show: (me: Me) => me.roles.includes('VERIFIER_ROLE') },
  { href: '/disputes', label: 'Disputes', icon: Scale },
  { href: '/wallet', label: 'Wallet', icon: Wallet },
  { href: '/analytics', label: 'Analytics', icon: ChartColumn },
  { href: '/admin', label: 'Administration', icon: ShieldCheck, show: (me: Me) => me.roles.includes('DEFAULT_ADMIN_ROLE') },
  { href: '/settings', label: 'Settings', icon: Settings },
];

/** Frame for signed-in pages. Sends signed-out visitors to the sign-in page. */
export function AppShell({ children }: { children: ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const path = usePathname();
  const client = useQueryClient();
  const { address } = useAccount();
  const [open, setOpen] = useState(false);
  const { data: inbox } = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: () => api.get<{ unread: number }>('/notifications?pageSize=1'),
    enabled: !!me.data,
    refetchInterval: 15_000,
  });

  useEffect(() => {
    if (me.data === null) router.replace(`/login?next=${encodeURIComponent(path)}`);
  }, [me.data, path, router]);
  useEffect(() => setOpen(false), [path]);

  if (me.error && !me.data)
    return (
      <main className="mx-auto max-w-lg px-4 py-24">
        <EmptyState title="TrustChain is not reachable" action={<Button onClick={() => me.refetch()}>Try again</Button>}>
          {me.error.message}
        </EmptyState>
      </main>
    );
  if (!me.data)
    return (
      <main className="p-8" role="status" aria-label="Loading">
        <Skeleton className="h-64" />
      </main>
    );
  const user = me.data;

  const signOut = async () => {
    await api.post('/auth/logout').catch(() => undefined);
    client.clear();
    router.replace('/');
  };

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside
        className={cn(
          'border-line bg-panel lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:border-r',
          open ? 'fixed inset-0 z-30 flex flex-col overflow-y-auto' : 'hidden',
        )}
      >
        <div className="flex items-center justify-between px-5 py-4">
          <Logo href="/dashboard" />
          <button type="button" className="p-2 lg:hidden" aria-label="Close menu" onClick={() => setOpen(false)}>
            <X className="size-5" />
          </button>
        </div>
        <nav aria-label="Workspace" className="flex-1 space-y-1 px-3">
          {NAV.filter((n) => !n.show || n.show(user)).map(({ href, label, icon: Icon }) => {
            const active = path === href || path.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 items-center gap-3 rounded-lg px-3 text-[15px]',
                  active ? 'bg-brand/15 font-medium text-ink' : 'text-muted hover:bg-raised hover:text-ink',
                )}
              >
                <Icon className={cn('size-[18px]', active && 'text-brand')} aria-hidden />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-line p-4">
          <p className="truncate font-medium">{user.business?.name ?? user.displayName ?? 'No business yet'}</p>
          <p className="font-mono text-[13px] text-muted">{shortHex(user.address)}</p>
          <Button variant="ghost" small className="mt-2 -ml-3" onClick={signOut}>
            <LogOut className="size-4" />
            Sign out
          </Button>
        </div>
      </aside>
      <div className="min-w-0">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-8">
          <button type="button" className="p-2 lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}>
            <Menu className="size-5" />
          </button>
          <span className="flex-1" />
          <Link
            href="/notifications"
            className="relative rounded-lg p-2.5 text-muted hover:bg-raised hover:text-ink"
            aria-label={`Notifications, ${inbox?.unread ?? 0} unread`}
          >
            <Bell className="size-5" />
            {!!inbox?.unread && (
              <span className="absolute right-0.5 top-0.5 min-w-5 rounded-full bg-gold px-1 text-center text-[13px] font-semibold leading-5 text-ground">
                {inbox.unread > 99 ? '99+' : inbox.unread}
              </span>
            )}
          </Link>
          <WalletButton />
        </div>
        {address && !same(address, user.address) && (
          <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-warn/40 bg-warn/10 px-4 py-3 text-[15px] sm:px-8">
            Your wallet is on {shortHex(address)}, but you are signed in as {shortHex(user.address)}.
            <LinkButton href="/login" small variant="secondary">
              Sign in with this account
            </LinkButton>
          </div>
        )}
        <main className="mx-auto max-w-6xl px-4 py-8 sm:px-8">{children}</main>
      </div>
    </div>
  );
}
