import { NextResponse, type NextRequest } from 'next/server';

/** Serves the API from the web origin, so the session cookie stays first-party. Read at runtime, not at build time. */
export function proxy(req: NextRequest) {
  const target = new URL(req.nextUrl.pathname + req.nextUrl.search, process.env.API_URL ?? 'http://127.0.0.1:4000');
  return NextResponse.rewrite(target);
}

export const config = { matcher: '/api/v1/:path*' };
