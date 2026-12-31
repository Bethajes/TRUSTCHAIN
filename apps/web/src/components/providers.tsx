'use client';
import '@rainbow-me/rainbowkit/styles.css';
import { darkTheme, RainbowKitProvider } from '@rainbow-me/rainbowkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Toaster } from 'sonner';
import { WagmiProvider } from 'wagmi';
import { ApiError } from '@/lib/api';
import { wagmiConfig } from '@/lib/wagmi';

const theme = darkTheme({ accentColor: '#2563eb', borderRadius: 'medium' });

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: (count, error) => count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500) },
        },
      }),
  );
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={client}>
        <RainbowKitProvider theme={theme}>{children}</RainbowKitProvider>
        <Toaster theme="dark" position="top-right" closeButton />
      </QueryClientProvider>
    </WagmiProvider>
  );
}
