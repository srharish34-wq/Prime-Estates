import { NextResponse } from 'next/server';
import { audit } from '@/lib/audit';
import { decrypt } from '@/lib/crypto';
import { connectDB } from '@/lib/db';
import { rateLimit } from '@/lib/rate-limit';
import { requireApiRole } from '@/lib/rbac';
import OwnerContact from '@/models/OwnerContact';
import Property from '@/models/Property';

/**
 * CEO only. The ONE place where the real owner name and full phone number leave the database.
 *   GET -> { kind: 'worker' | 'customer', owner: { name, phone, email, phoneReadable } | null }
 *
 * Every successful call is written to the audit log BEFORE the details are sent.
 * If the log cannot be written, the details are NOT sent. [id] is the Property ID.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PROPERTY_ID = /^PE-\d{4}-\d{5}$/;

// "private, no-store" keeps owner details out of every cache, including the browser's.
const NO_CACHE = { 'Cache-Control': 'private, no-store, max-age=0' };

function fail(status: number, error: string, headers: Record<string, string> = {}) {
  return NextResponse.json({ error }, { status, headers: { ...NO_CACHE, ...headers } });
}

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  try {
    const ceo = await requireApiRole('CEO');
    if (!ceo) return fail(401, 'Please log in again.');

    const propertyId = String(params.id ?? '').trim().toUpperCase();
    if (!PROPERTY_ID.test(propertyId)) return fail(404, 'Property not found.');

    // Reading private details in bulk would be a warning sign, so this is limited.
    const limit = await rateLimit(`ceo-owner:${ceo.id}`, 60, 3600);
    if (!limit.ok) return fail(429, 'You have opened many owner records. Please wait a while.', { 'Retry-After': String(limit.retryAfter) });

    await connectDB();
    // Drafts are private to the worker, so their owner details are not available here.
    const p = await Property.findOne({ propertyId, status: { $ne: 'DRAFT' } }).select('_id source').lean<{ _id: { toString(): string }; source?: string } | null>();
    if (!p) return fail(404, 'Property not found.');
    const kind = p.source === 'customer' ? 'customer' : 'worker';

    const owner = await OwnerContact.findOne({ property: p._id })
      .select('ownerName ownerPhoneEnc ownerEmail')
      .lean<{ ownerName?: string; ownerPhoneEnc?: string; ownerEmail?: string } | null>();

    // Nothing was saved, so nothing is viewed and nothing needs logging.
    if (!owner) return NextResponse.json({ kind, owner: null }, { headers: NO_CACHE });

    // Record the view first. If this throws, the outer catch answers 500 and no owner detail is sent.
    await audit({ actorId: ceo.id, action: 'OWNER_CONTACT_VIEWED', entityType: 'Property', entityId: propertyId, details: { kind } });

    let phone = '';
    let phoneReadable = true;
    if (owner.ownerPhoneEnc) {
      try {
        phone = decrypt(owner.ownerPhoneEnc);
      } catch {
        phoneReadable = false; // for example the encryption key was changed
      }
    }

    return NextResponse.json(
      { kind, owner: { name: owner.ownerName ?? '', phone, email: owner.ownerEmail ?? '', phoneReadable } },
      { headers: NO_CACHE },
    );
  } catch (err) {
    console.error('[api/ceo/properties/:id/owner] failed:', err);
    return fail(500, 'Could not load the owner details. Please try again.');
  }
}