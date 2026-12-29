import type { MetadataRoute } from 'next';
import { SITE } from '@/lib/site-config';
import { connectDB } from '@/lib/db';
import Property from '@/models/Property';

// Rebuild the sitemap at most once an hour.
export const revalidate = 3600;

const base = SITE.url.replace(/\/$/, '');

const staticPages: { path: string; priority: number; changeFrequency: 'daily' | 'weekly' | 'monthly' }[] = [
  { path: '', priority: 1, changeFrequency: 'daily' },
  { path: '/buy', priority: 0.9, changeFrequency: 'daily' },
  { path: '/sell', priority: 0.7, changeFrequency: 'monthly' },
  { path: '/joint-venture', priority: 0.7, changeFrequency: 'monthly' },
  { path: '/about', priority: 0.6, changeFrequency: 'monthly' },
  { path: '/reviews', priority: 0.6, changeFrequency: 'weekly' },
  { path: '/contact', priority: 0.6, changeFrequency: 'monthly' },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const pages: MetadataRoute.Sitemap = staticPages.map((p) => ({
    url: `${base}${p.path}`,
    lastModified: now,
    changeFrequency: p.changeFrequency,
    priority: p.priority,
  }));

  // Approved properties only. Sold-out ones stay listed (they remain visible on the site).
  // If the database is unreachable (for example during a build), the static pages are still returned.
  try {
    await connectDB();
    const properties = await Property.find({ status: 'APPROVED', isActive: true })
      .select('propertyId updatedAt')
      .sort({ updatedAt: -1 })
      .limit(45000) // sitemap limit is 50,000 URLs
      .lean();

    for (const p of properties) {
      pages.push({
        url: `${base}/property/${p.propertyId}`,
        lastModified: p.updatedAt ?? now,
        changeFrequency: 'weekly',
        priority: 0.8,
      });
    }
  } catch (err) {
    console.error('[sitemap] could not load properties:', err);
  }

  return pages;
}