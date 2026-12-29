import { NextRequest, NextResponse } from 'next/server';
import { listPublicProperties, parsePropertyFilters, type SearchParams } from '@/lib/public-queries';
import { clientIp, rateLimit } from '@/lib/rate-limit';

/**
 * Public property search. Returns approved, active listings only (sold ones included,
 * flagged isSold). Owner name, phone and the full address are never part of the answer,
 * because public-queries.ts only selects an allow-list of fields.
 *
 * Example: GET /api/properties?state=Tamil%20Nadu&category=RESIDENTIAL&page=2&pageSize=12
 */
export const runtime = 'nodejs';

const CACHE = 'public, s-maxage=60, stale-while-revalidate=300';

export async function GET(req: NextRequest) {
  try {
    const limit = await rateLimit(`properties:${clientIp(req)}`, 120, 60);
    if (!limit.ok) {
      return NextResponse.json(
        { error: 'Too many requests. Please wait a moment and try again.' },
        { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': String(limit.retryAfter) } },
      );
    }

    // parsePropertyFilters cleans and validates every value, so nothing raw reaches the database.
    const params: SearchParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const filters = parsePropertyFilters(params);

    const size = parseInt(String(params.pageSize ?? ''), 10);
    filters.pageSize = Number.isFinite(size) ? Math.min(24, Math.max(1, size)) : 12;

    const result = await listPublicProperties(filters);
    return NextResponse.json(result, { headers: { 'Cache-Control': CACHE } });
  } catch (err) {
    console.error('[api/properties] failed:', err);
    return NextResponse.json(
      { error: 'Could not load properties. Please try again.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}