import '@fontsource-variable/inter';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';

export const metadata: Metadata = {
  title: { default: 'TrustChain', template: '%s | TrustChain' },
  description: 'Escrow, milestone verification and product provenance for agricultural export trade.',
};
export const viewport: Viewport = { themeColor: '#0a1222' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
