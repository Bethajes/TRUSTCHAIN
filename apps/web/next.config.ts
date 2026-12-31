import type { NextConfig } from 'next';
import { join } from 'node:path';

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const config: NextConfig = {
  output: 'standalone',
  // Uploads up to 10 MB, plus the form around them, pass through to the API.
  experimental: { proxyClientMaxBodySize: '12mb' },
  outputFileTracingRoot: join(import.meta.dirname, '../..'),
  poweredByHeader: false,
  headers: async () => [{ source: '/:path*', headers: securityHeaders }],
};
export default config;
