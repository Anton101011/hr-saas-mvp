import type { NextConfig } from 'next';
// Deployment configuration for our own backend; never collected from users.
const backend = new URL(process.env.INTERNAL_API_ORIGIN || 'http://127.0.0.1:4000');
if (!['http:', 'https:'].includes(backend.protocol) || backend.username || backend.password || backend.pathname !== '/' || backend.search || backend.hash) throw new Error('INTERNAL_API_ORIGIN must be a plain HTTP(S) origin');
const nextConfig: NextConfig = {
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: `${backend.origin}/api/v1/:path*` }];
  },
};
export default nextConfig;
