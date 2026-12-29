import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import City from '@/models/City';
import District from '@/models/District';
import State from '@/models/State';

/**
 * Public, read-only. Powers the State > District > City dropdowns everywhere.
 *   GET /api/locations?level=states
 *   GET /api/locations?level=districts&state=Tamil%20Nadu
 *   GET /api/locations?level=cities&state=Tamil%20Nadu&district=Coimbatore
 * Always answers { items: string[] }.
 */
export const runtime = 'nodejs';

const CACHE = 'public, s-maxage=3600, stale-while-revalidate=86400';
const MAX_CITIES = 3000;
const EN = { locale: 'en', strength: 2 }; // match names without caring about upper/lower case

type Named = { _id: { toString(): string }; name: string };
type IdOnly = { _id: { toString(): string } };

const respond = (items: string[]) => NextResponse.json({ items }, { headers: { 'Cache-Control': CACHE } });
const bad = (status: number, error: string) =>
  NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });

/** Unique names, A to Z. */
function tidy(names: string[]): string[] {
  const seen = new Map<string, string>();
  for (const n of names) {
    const v = n.trim();
    if (v && !seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v);
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
}

const param = (sp: URLSearchParams, key: string) => (sp.get(key) ?? '').trim().slice(0, 80);

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const level = sp.get('level');
    await connectDB();

    if (level === 'states') {
      const rows = await State.find().select('name').lean<Named[]>();
      return respond(tidy(rows.map((r) => r.name)));
    }

    if (level !== 'districts' && level !== 'cities') {
      return bad(400, 'level must be states, districts or cities.');
    }

    const stateName = param(sp, 'state');
    if (!stateName) return bad(400, 'state is required.');

    const state = await State.findOne({ name: stateName }).collation(EN).select('_id').lean<IdOnly | null>();
    if (!state) return respond([]); // unknown state: an empty list, not an error

    if (level === 'districts') {
      const rows = await District.find({ state: state._id }).select('name').lean<Named[]>();
      return respond(tidy(rows.map((r) => r.name)));
    }

    const districtName = param(sp, 'district');
    if (!districtName) return bad(400, 'district is required.');

    const district = await District.findOne({ state: state._id, name: districtName })
      .collation(EN)
      .select('_id')
      .lean<IdOnly | null>();
    if (!district) return respond([]);

    const rows = await City.find({ district: district._id }).select('name').limit(MAX_CITIES).lean<Named[]>();
    return respond(tidy(rows.map((r) => r.name)));
  } catch (err) {
    console.error('[api/locations] failed:', err);
    return bad(500, 'Could not load locations. Please try again.');
  }
}