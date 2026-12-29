/** @type {import('next').NextConfig} */

// Allows <Image> to load pictures stored in Supabase Storage.
function supabaseHost() {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname;
  } catch {
    return null;
  }
}

const host = supabaseHost();

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
];

const noIndex = [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
    experimental: {
    // Keeps Mongoose working correctly inside Next.js server code.
    serverComponentsExternalPackages: ['mongoose'],
    // Banner, logo and service images (limit is 4 MB per image).
    serverActions: { bodySizeLimit: '4.5mb' },
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: host
      ? [{ protocol: 'https', hostname: host, pathname: '/storage/v1/object/public/**' }]
      : [],
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Worker and CEO portals must never appear in Google.
      { source: '/worker/:path*', headers: noIndex },
      { source: '/ceo/:path*', headers: noIndex },
      { source: '/login', headers: noIndex },
    ];
  },
};

export default nextConfig;