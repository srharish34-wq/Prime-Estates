import { NextRequest, NextResponse } from 'next/server';
import { getPublicProperty } from '@/lib/public-queries';
import { clientIp, rateLimit } from '@/lib/rate-limit';

/**
 * Public details of ONE approved property, answered as { property }.
 * Anything that is not approved and active (drafts, pending, rejected, hidden) is a plain 404,
 * so nobody can find out whether such a record exists.
 */
export const runtime = 'nodejs';

const CACHE = 'public, s-maxage=60, stale-while-revalidate=300';
const PROPERTY_ID = /^PE-\d{4}-\d{5}$/;

const failure = (status: number, error: string) =>
  NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(req: NextRequest, { params }: { params: { propertyId: string } }) {
  try {
    // Check the format first. A wrong ID never touches the database.
    const propertyId = String(params.propertyId ?? '').trim().toUpperCase();
    if (!PROPERTY_ID.test(propertyId)) return failure(404, 'Property not found.');

    const limit = await rateLimit(`property:${clientIp(req)}`, 120, 60);
    if (!limit.ok) {
      return NextResponse.json(
        { error: 'Too many requests. Please wait a moment and try again.' },
        { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': String(limit.retryAfter) } },
      );
    }

    const property = await getPublicProperty(propertyId);
    if (!property) return failure(404, 'Property not found.');

    return NextResponse.json({ property }, { headers: { 'Cache-Control': CACHE } });
  } catch (err) {
    console.error('[api/properties/:id] failed:', err);
    return failure(500, 'Could not load this property. Please try again.');
  }
}