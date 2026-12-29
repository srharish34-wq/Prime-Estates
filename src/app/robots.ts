import type { MetadataRoute } from 'next';
import { SITE } from '@/lib/site-config';

const base = SITE.url.replace(/\/$/, '');

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        // Private portals and backend routes must never be indexed.
        disallow: ['/worker/', '/ceo/', '/api/', '/login'],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}