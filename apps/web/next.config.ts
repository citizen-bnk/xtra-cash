import type { NextConfig } from 'next';
import path from 'node:path';

const config: NextConfig = {
  transpilePackages: ['@xtra/shared', '@xtra/ui'],
  poweredByHeader: false,
  outputFileTracingRoot: path.join(__dirname, '../..'),
  async redirects() {
    // OAuth uses session storage scoped to the browser origin.
    return ['/login', '/register'].flatMap(source =>
      ['www.xtra-cash.com', 'xtra-cash.vercel.app'].map(value => ({
        source,
        has: [{ type: 'host' as const, value }],
        destination: 'https://xtra-cash.com' + source,
        permanent: false,
      })),
    );
  },
};
export default config;
