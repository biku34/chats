import type { NextConfig } from 'next';

const config: NextConfig = {
  async rewrites() {
    return [{ source: '/health', destination: '/api/v1/health' }];
  },
  async headers() {
    // Icons and brand files keep their names between releases, so they are cached for a week and
    // refreshed in the background; build output under /_next/static is already cached for a year.
    const week = 'public, max-age=604800, stale-while-revalidate=86400';
    return [
      { source: '/icons/:path*', headers: [{ key: 'Cache-Control', value: week }] },
      { source: '/brand/:path*', headers: [{ key: 'Cache-Control', value: week }] },
      { source: '/offline.html', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400' }] },
      // The service worker must always be checked, or app updates would wait on a stale copy.
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ];
  },
};

export default config;
