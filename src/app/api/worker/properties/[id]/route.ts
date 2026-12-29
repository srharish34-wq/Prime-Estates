import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { rateLimit } from '@/lib/rate-limit';
import { requireApiRole, type ApiUser } from '@/lib/rbac';
import { PRIVATE_BUCKET, getSupabase } from '@/lib/supabase';
import { getWorkerProperty } from '@/lib/worker-queries';
import OwnerContact from '@/models/OwnerContact';
import Property from '@/models/Property';

/**
 * Worker only, and only for the worker's OWN records.
 *   GET    -> one property: { property }. It never contains the owner's name or full phone number.
 *   DELETE -> delete one of my DRAFTS (with its photos and owner record). Submitted records cannot be deleted.
 * A record that belongs to someone else is answered exactly like one that does not exist (404).
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PROPERTY_ID = /^PE-\d{4}-\d{5}$/;

function fail(status: number, error: string, headers: Record<string, string> = {}) {
  return NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

function sameSite(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    const host = new URL(origin).host;
    return [req.headers.get('host'), req.headers.get('x-forwarded-host')].includes(host);
  } catch {
    return false;
  }
}

async function worker(): Promise<ApiUser | NextResponse> {
  const user = await requireApiRole('WORKER');
  if (!user) return fail(401, 'Please log in again.');
  if (user.mustChangePassword) return fail(403, 'PASSWORD_CHANGE_REQUIRED');
  return user;
}

const idOf = (params: { id: string }) => String(params.id ?? '').trim().toUpperCase();

/* ---------- GET ---------- */
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await worker();
    if (user instanceof NextResponse) return user;

    const propertyId = idOf(params);
    if (!PROPERTY_ID.test(propertyId)) return fail(404, 'Property not found.');

    const limit = await rateLimit(`worker-detail:${user.id}`, 240, 60);
    if (!limit.ok) return fail(429, 'Too many requests. Please wait a moment.', { 'Retry-After': String(limit.retryAfter) });

    await connectDB();
    const property = await getWorkerProperty(user.id, propertyId);
    if (!property) return fail(404, 'Property not found.');

    return NextResponse.json({ property }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/worker/properties/:id] GET failed:', err);
    return fail(500, 'Could not load this property. Please try again.');
  }
}

/* ---------- DELETE (drafts only) ---------- */
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');
    const user = await worker();
    if (user instanceof NextResponse) return user;

    const propertyId = idOf(params);
    if (!PROPERTY_ID.test(propertyId)) return fail(404, 'Property not found.');

    const limit = await rateLimit(`worker-delete:${user.id}`, 120, 3600);
    if (!limit.ok) return fail(429, 'Too many requests. Please wait a moment.', { 'Retry-After': String(limit.retryAfter) });

    await connectDB();

    // One atomic step: only MY record, and only while it is still a draft.
    const gone = await Property.findOneAndDelete({ propertyId, submittedBy: user.id, status: 'DRAFT' })
      .select('_id images')
      .lean<{ _id: { toString(): string }; images?: { path?: string }[] } | null>();

    if (!gone) {
      // Tell "not a draft any more" apart from "not found", for my own records only.
      const mine = await Property.findOne({ propertyId, submittedBy: user.id }).select('_id').lean();
      return mine ? fail(409, 'Only drafts can be deleted. This property has already been submitted.') : fail(404, 'Property not found.');
    }

    // The draft is gone. Cleaning up its owner record and photos is best effort.
    try {
      await OwnerContact.deleteOne({ property: gone._id });
    } catch (err) {
      console.error('[api/worker/properties/:id] could not delete the owner record:', err);
    }
    const mine = (gone.images ?? []).map((i) => i.path).filter((p): p is string => !!p && p.startsWith(`${user.id}/`));
    if (mine.length > 0) {
      try {
        const { error } = await getSupabase().storage.from(PRIVATE_BUCKET).remove(mine);
        if (error) console.error('[api/worker/properties/:id] could not delete photos:', error.message);
      } catch (err) {
        console.error('[api/worker/properties/:id] could not delete photos:', err);
      }
    }

    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/worker/properties/:id] DELETE failed:', err);
    return fail(500, 'Could not delete the draft. Please try again.');
  }
}