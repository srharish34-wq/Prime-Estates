import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { audit } from '@/lib/audit';
import { CATEGORY_OPTIONS } from '@/lib/constants';
import { connectDB } from '@/lib/db';
import { rateLimit } from '@/lib/rate-limit';
import { requireApiRole, type ApiUser } from '@/lib/rbac';
import Property from '@/models/Property';
import User from '@/models/User';

/**
 * CEO only. Every property record except drafts (drafts stay private to the worker).
 *   GET   -> search and list, 25 at a time. Query: q, status, source, worker, state, category,
 *            availability, visibility, page, pageSize.
 *            Answers { items, total, page, pageSize, totalPages }.
 *            Only the MASKED owner phone is in the list. The real owner details are
 *            at /api/ceo/properties/[id]/owner, which is written to the audit log.
 *   PATCH -> { action:'archive'|'restore', id }                              hide / show an approved listing
 *            { action:'edit', id, title, description, priceOnRequest, price } edit the public wording
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY = 6_000;
const PROPERTY_ID = /^PE-\d{4}-\d{5}$/;
const OBJECT_ID = /^[a-f\d]{24}$/i;
const STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'NEEDS_CORRECTION'];
const CATEGORY_KEYS: string[] = CATEGORY_OPTIONS.map((c) => c.value);
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

type Id = { toString(): string };
interface Row {
  propertyId: string;
  title: string;
  category: string;
  subtype?: string;
  state?: string;
  district?: string;
  city?: string;
  status: string;
  source?: string;
  isActive?: boolean;
  isSold?: boolean;
  price?: number | null;
  priceOnRequest?: boolean;
  ownerPhoneMasked?: string;
  submittedBy?: Id | null;
  submittedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/* ---------- helpers ---------- */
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

const clean = (v: unknown) => (typeof v === 'string' ? v.replace(CONTROL, '').trim() : '');
const upper = (v: unknown) => (typeof v === 'string' ? v.trim().toUpperCase() : '');
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function revalidatePublic(id: string) {
  revalidatePath('/');
  revalidatePath('/buy');
  revalidatePath(`/property/${id}`);
  revalidatePath('/ceo');
  revalidatePath('/ceo/properties');
}

/* ---------- GET ---------- */
export async function GET(req: NextRequest) {
  try {
    const ceo = await ceoOnly();
    if (ceo instanceof NextResponse) return ceo;

    const limit = await rateLimit(`ceo-props:${ceo.id}`, 240, 60);
    if (!limit.ok) return fail(429, 'Too many requests. Please wait a moment.', {}, { 'Retry-After': String(limit.retryAfter) });

    const sp = req.nextUrl.searchParams;
    const get = (k: string) => (sp.get(k) ?? '').trim();

    const q = get('q').slice(0, 60);
    const statusRaw = get('status').toUpperCase();
    const status = STATUSES.includes(statusRaw) ? statusRaw : 'ALL';
    const source = get('source');
    const worker = OBJECT_ID.test(get('worker')) ? get('worker') : '';
    const state = get('state').slice(0, 40);
    const catRaw = get('category').toUpperCase();
    const category = CATEGORY_KEYS.includes(catRaw) ? catRaw : '';
    const availability = get('availability');
    const visibility = get('visibility');
    const page = Math.max(1, Math.min(500, parseInt(get('page'), 10) || 1));
    const sizeRaw = parseInt(get('pageSize'), 10);
    const pageSize = Number.isFinite(sizeRaw) ? Math.min(50, Math.max(1, sizeRaw)) : 25;

    const filter: Record<string, unknown> = { status: status === 'ALL' ? { $ne: 'DRAFT' } : status };
    if (source === 'customer') filter.source = 'customer';
    if (source === 'worker') filter.source = { $ne: 'customer' };
    if (worker) filter.submittedBy = worker;
    if (state) filter.state = state;
    if (category) filter.category = category;
    if (availability === 'available') filter.isSold = { $ne: true };
    if (availability === 'sold') filter.isSold = true;
    if (visibility === 'live') {
      filter.isActive = { $ne: false };
      if (status === 'ALL') filter.status = 'APPROVED';
    }
    if (visibility === 'archived') filter.isActive = false;
    if (q) {
      if (PROPERTY_ID.test(q.toUpperCase())) filter.propertyId = q.toUpperCase();
      else {
        const rx = new RegExp(escapeRegex(q), 'i');
        filter.$or = [{ propertyId: rx }, { title: rx }, { city: rx }, { district: rx }];
      }
    }

    await connectDB();
    const [rows, total] = await Promise.all([
      Property.find(filter)
        .select('propertyId title category subtype state district city status source isActive isSold price priceOnRequest ownerPhoneMasked submittedBy submittedAt createdAt updatedAt')
        .sort({ updatedAt: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean<Row[]>(),
      Property.countDocuments(filter),
    ]);

    const workerIds = Array.from(new Set(rows.map((r) => r.submittedBy?.toString()).filter((v): v is string => !!v)));
    const people = workerIds.length
      ? await User.find({ _id: { $in: workerIds } }).select('name workerId').lean<{ _id: Id; name: string; workerId?: string }[]>()
      : [];
    const personById = new Map(people.map((p) => [p._id.toString(), p]));

    const items = rows.map((r) => {
      const by = r.submittedBy ? personById.get(r.submittedBy.toString()) : undefined;
      return {
        propertyId: r.propertyId,
        title: r.title,
        category: r.category,
        subtype: r.subtype ?? '',
        state: r.state ?? '',
        district: r.district ?? '',
        city: r.city ?? '',
        status: r.status,
        source: r.source === 'customer' ? 'customer' : 'worker',
        isActive: r.isActive !== false,
        isSold: !!r.isSold,
        price: r.price ?? null,
        priceOnRequest: !!r.priceOnRequest,
        ownerPhoneMasked: r.ownerPhoneMasked ?? '',
        submittedBy: r.submittedBy ? { id: r.submittedBy.toString(), name: by?.name ?? 'Worker', workerId: by?.workerId ?? '' } : null,
        submittedAt: r.submittedAt ? new Date(r.submittedAt).toISOString() : null,
        createdAt: new Date(r.createdAt).toISOString(),
        updatedAt: new Date(r.updatedAt).toISOString(),
      };
    });

    return NextResponse.json(
      { items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    console.error('[api/ceo/properties] GET failed:', err);
    return fail(500, 'Could not load the properties. Please try again.');
  }
}

/* ---------- PATCH ---------- */
const baseSchema = z.object({
  action: z.enum(['archive', 'restore', 'edit'], { errorMap: () => ({ message: 'Choose archive, restore or edit.' }) }),
  id: z.preprocess(upper, z.string().regex(PROPERTY_ID, 'That property is not valid.')),
});

const editSchema = z
  .object({
    title: z.preprocess(clean, z.string().min(5, 'The title must be at least 5 characters.').max(120, 'The title is too long.')),
    description: z.preprocess(clean, z.string().min(20, 'The description must be at least 20 characters.').max(2000, 'The description is too long.')),
    priceOnRequest: z.preprocess((v) => v === true, z.boolean()),
    price: z.preprocess(
      (v) => (v === null || v === undefined || v === '' ? null : typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN),
      z.number({ invalid_type_error: 'Enter a valid price.' }).finite('Enter a valid price.').int('Enter the price in whole rupees.').positive('Enter a valid price.').max(1e11, 'That price is too large.').nullable(),
    ),
  })
  .superRefine((d, ctx) => {
    if (!d.priceOnRequest && d.price === null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['price'], message: 'Enter the price, or choose "Price on request".' });
    }
  });

function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export async function PATCH(req: NextRequest) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');
    const ceo = await ceoOnly();
    if (ceo instanceof NextResponse) return ceo;

    if (!(req.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) return fail(415, 'Unsupported request.');
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return fail(413, 'The request is too large.');
    const raw = await req.text();
    if (raw.length > MAX_BODY) return fail(413, 'The request is too large.');

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return fail(400, 'Invalid request.');
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return fail(400, 'Invalid request.');

    const limit = await rateLimit(`ceo-props-write:${ceo.id}`, 300, 3600);
    if (!limit.ok) return fail(429, 'Too many changes. Please wait a while.', {}, { 'Retry-After': String(limit.retryAfter) });

    const base = baseSchema.safeParse(body);
    if (!base.success) return fail(400, 'Please check the details and try again.', { fieldErrors: fieldErrorsOf(base.error) });
    const { action, id } = base.data;

    await connectDB();

    if (action === 'archive' || action === 'restore') {
      // Only approved listings can be hidden or shown again.
      const found = await Property.findOneAndUpdate({ propertyId: id, status: 'APPROVED' }, { $set: { isActive: action === 'restore' } })
        .select('_id')
        .lean();
      if (!found) return fail(404, 'That property could not be found (only approved listings can be hidden).');

      await audit({ actorId: ceo.id, action: action === 'restore' ? 'PROPERTY_RESTORED' : 'PROPERTY_ARCHIVED', entityType: 'Property', entityId: id });
      revalidatePublic(id);
      return NextResponse.json({ ok: true, propertyId: id, isActive: action === 'restore' }, { headers: { 'Cache-Control': 'no-store' } });
    }

    // action === 'edit'
    const parsed = editSchema.safeParse(body);
    if (!parsed.success) return fail(400, 'Please check the details and try again.', { fieldErrors: fieldErrorsOf(parsed.error) });
    const d = parsed.data;
    const next = { title: d.title, description: d.description, priceOnRequest: d.priceOnRequest, price: d.priceOnRequest ? null : d.price };

    const before = await Property.findOneAndUpdate({ propertyId: id, status: { $ne: 'DRAFT' } }, { $set: next })
      .select('title price priceOnRequest')
      .lean<{ title: string; price?: number | null; priceOnRequest?: boolean } | null>();
    if (!before) return fail(404, 'Property not found.');

    // The old values are kept in the audit log.
    await audit({
      actorId: ceo.id,
      action: 'PROPERTY_EDITED',
      entityType: 'Property',
      entityId: id,
      details: {
        before: { title: before.title, price: before.price ?? null, priceOnRequest: !!before.priceOnRequest },
        after: { title: next.title, price: next.price, priceOnRequest: next.priceOnRequest },
      },
    });
    revalidatePublic(id);
    return NextResponse.json({ ok: true, propertyId: id }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/ceo/properties] PATCH failed:', err);
    return fail(500, 'Could not save the change. Please try again.');
  }
}