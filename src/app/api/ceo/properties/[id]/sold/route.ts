import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { audit } from '@/lib/audit';
import { connectDB } from '@/lib/db';
import { notifyUser } from '@/lib/notify';
import { rateLimit } from '@/lib/rate-limit';
import { requireApiRole, type ApiUser } from '@/lib/rbac';
import Property from '@/models/Property';

/**
 * CEO only. [id] is the Property ID. Only an APPROVED property can be marked.
 *   POST   { note?, soldOn? }  mark SOLD OUT   (soldOn is a date like 2026-12-14, today or earlier, India time)
 *   DELETE                      mark AVAILABLE again (the red seal is removed)
 *   Both answer { ok, propertyId, isSold, soldAt }.
 *
 * The red seal appears on the website and in the worker portal straight away.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY = 1_000;
const PROPERTY_ID = /^PE-\d{4}-\d{5}$/;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const IST_MS = 5.5 * 60 * 60 * 1000;
const todayIST = () => new Date(Date.now() + IST_MS).toISOString().slice(0, 10);

type Id = { toString(): string };
type Found = { title: string; submittedBy?: Id | null };

function fail(status: number, error: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  return NextResponse.json({ error, ...extra }, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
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

async function ceoOnly(): Promise<ApiUser | NextResponse> {
  const user = await requireApiRole('CEO');
  return user ?? fail(401, 'Please log in again.');
}

const schema = z.object({
  note: z.preprocess((v) => (typeof v === 'string' ? v.replace(CONTROL, '').trim() : ''), z.string().max(200, 'The note is too long (maximum 200 characters).')),
  soldOn: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() : ''),
    z
      .string()
      .refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use a date like 2026-12-14.')
      .refine((v) => v === '' || (v >= '2000-01-01' && v <= todayIST()), 'Choose a sold date that is today or earlier.'),
  ),
});

function revalidateAll(id: string) {
  revalidatePath('/');
  revalidatePath('/buy');
  revalidatePath(`/property/${id}`);
  revalidatePath('/ceo');
  revalidatePath('/ceo/sold-out');
  revalidatePath('/ceo/properties');
}

async function tellWorker(found: Found, propertyId: string, type: 'SOLD' | 'GENERAL', title: string, message: string) {
  if (!found.submittedBy) return; // customer sale requests have no worker
  try {
    await notifyUser({ userId: found.submittedBy.toString(), type, title, message, link: `/worker/my-uploads/${propertyId}` });
  } catch (err) {
    console.error('[sold] could not notify the worker:', err);
  }
}

/* ---------- POST: mark sold out ---------- */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');
    const ceo = await ceoOnly();
    if (ceo instanceof NextResponse) return ceo;

    const propertyId = String(params.id ?? '').trim().toUpperCase();
    if (!PROPERTY_ID.test(propertyId)) return fail(404, 'Property not found.');

    // The body is optional ({} is fine).
    let body: unknown = {};
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return fail(413, 'The request is too large.');
    const raw = await req.text();
    if (raw.length > MAX_BODY) return fail(413, 'The request is too large.');
    if (raw.trim()) {
      try {
        body = JSON.parse(raw);
      } catch {
        return fail(400, 'Invalid request.');
      }
      if (typeof body !== 'object' || body === null || Array.isArray(body)) return fail(400, 'Invalid request.');
    }

    const limit = await rateLimit(`ceo-sold:${ceo.id}`, 200, 3600);
    if (!limit.ok) return fail(429, 'Too many changes. Please wait a while.', {}, { 'Retry-After': String(limit.retryAfter) });

    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!fieldErrors[key]) fieldErrors[key] = issue.message;
      }
      return fail(400, 'Please check the details and try again.', { fieldErrors });
    }
    const { note, soldOn } = parsed.data;
    const soldAt = soldOn ? new Date(`${soldOn}T12:00:00+05:30`) : new Date();

    await connectDB();
    // Atomic: only an approved property that is not already sold can be marked. A second click changes nothing.
    const done = await Property.findOneAndUpdate(
      { propertyId, status: 'APPROVED', isSold: { $ne: true } },
      { $set: { isSold: true, soldAt, soldBy: ceo.id, soldNote: note } },
    )
      .select('title submittedBy')
      .lean<Found | null>();

    if (!done) {
      const exists = await Property.findOne({ propertyId }).select('status isSold').lean<{ status: string; isSold?: boolean } | null>();
      if (!exists) return fail(404, 'Property not found.');
      if (exists.isSold) return fail(409, 'This property is already marked as sold out.');
      return fail(409, 'Only approved properties can be marked as sold out.', { status: exists.status });
    }

    await audit({ actorId: ceo.id, action: 'PROPERTY_SOLD', entityType: 'Property', entityId: propertyId, details: note ? { note } : undefined });
    await tellWorker(done, propertyId, 'SOLD', 'Property sold', `${done.title} (${propertyId}) has been marked as sold out.`);
    revalidateAll(propertyId);

    return NextResponse.json({ ok: true, propertyId, isSold: true, soldAt: soldAt.toISOString() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/ceo/properties/:id/sold] POST failed:', err);
    return fail(500, 'Could not mark the property as sold out. Please try again.');
  }
}

/* ---------- DELETE: mark available again ---------- */
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');
    const ceo = await ceoOnly();
    if (ceo instanceof NextResponse) return ceo;

    const propertyId = String(params.id ?? '').trim().toUpperCase();
    if (!PROPERTY_ID.test(propertyId)) return fail(404, 'Property not found.');

    const limit = await rateLimit(`ceo-sold:${ceo.id}`, 200, 3600);
    if (!limit.ok) return fail(429, 'Too many changes. Please wait a while.', {}, { 'Retry-After': String(limit.retryAfter) });

    await connectDB();
    const done = await Property.findOneAndUpdate({ propertyId, isSold: true }, { $set: { isSold: false, soldAt: null, soldNote: '' } })
      .select('title submittedBy')
      .lean<Found | null>();

    if (!done) {
      const exists = await Property.findOne({ propertyId }).select('_id').lean();
      return exists ? fail(409, 'This property was not marked as sold out.') : fail(404, 'Property not found.');
    }

    await audit({ actorId: ceo.id, action: 'PROPERTY_AVAILABLE', entityType: 'Property', entityId: propertyId });
    await tellWorker(done, propertyId, 'GENERAL', 'Property available again', `${done.title} (${propertyId}) is available again.`);
    revalidateAll(propertyId);

    return NextResponse.json({ ok: true, propertyId, isSold: false, soldAt: null }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/ceo/properties/:id/sold] DELETE failed:', err);
    return fail(500, 'Could not mark the property as available. Please try again.');
  }
}