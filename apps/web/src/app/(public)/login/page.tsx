'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { useAccount } from 'wagmi';
import { Button, Card } from '@/components/ui';
import { WalletButton } from '@/components/wallet-button';
import { useAction, useAppConfig, useSignIn } from '@/lib/hooks';

/** Only same-site paths are followed after sign-in. */
const safeNext = (v: string | null) => (v && /^\/(?![/\\])/.test(v) ? v : '/dashboard');

function Login() {
  const { isConnected } = useAccount();
  const signIn = useSignIn();
  const { busy, run } = useAction();
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const config = useAppConfig();
  return (
    <Card className="mx-auto max-w-md">
      <h1 className="text-2xl font-semibold">Sign in with your wallet</h1>
      <p className="mt-2 text-muted">Your wallet is your account. New wallets are registered on the first sign-in.</p>
      <ol className="mt-6 space-y-6">
        <li>
          <p className="mb-2 font-medium">1. Connect</p>
          <WalletButton />
        </li>
        <li>
          <p className="mb-2 font-medium">2. Sign a message</p>
          <Button
            busy={busy}
            disabled={!isConnected || !config.data}
            onClick={() =>
              run(async () => {
                await signIn();
                router.replace(next);
              })
            }
          >
            Sign in
          </Button>
          <p className="mt-2 text-sm text-muted">This proves you own the wallet. It costs nothing and moves no funds.</p>
        </li>
      </ol>
      {config.error && (
        <p role="alert" className="mt-4 text-bad">
          {config.error.message}
        </p>
      )}
    </Card>
  );
}

export default function LoginPage() {
  return (
    <main className="px-4 py-12">
      <Suspense>
        <Login />
      </Suspense>
    </main>
  );
}
