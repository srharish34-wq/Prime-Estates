import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { audit } from '@/lib/audit';
import { connectDB } from '@/lib/db';
import { rateLimit } from '@/lib/rate-limit';
import { requireApiRole, type ApiUser } from '@/lib/rbac';
import Review from '@/models/Review';

/**
 * CEO only. Moderate client reviews.
 *   GET    ?tab=pending|approved|hidden &page=1 &pageSize=20  -> { items, total, page, pageSize, totalPages, counts }
 *   POST   add a REAL review you received. { name, location?, rating, text, note?, permission: true }  -> 201 { review }
 *   PATCH  { id, action: 'approve' | 'hide' }                  -> { ok }
 *   DELETE ?id=<review id>                                      -> { ok }
 * Errors are answered as { error, fieldErrors? }.
 *
 * "permission: true" must be sent. It records that the client agreed to have these words published.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY = 4_000;
const OBJECT_ID = /^[a-f\d]{24}$/i;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const NOTES = ['Bought a property', 'Sold a property', 'Joint venture', 'Other service'];
const TABS = ['pending', 'approved', 'hidden'] as const;

type Tab = (typeof TABS)[number];
type Id = { toString(): string };
interface Row {
  _id: Id;
  name: string;
  location?: string;
  rating?: number;
  text: string;
  note?: string;
  source?: string;
  isApproved?: boolean;
  isHidden?: boolean;
  createdAt: Date;
}

const FILTERS: Record<Tab, Record<string, unknown>> = {
  pending: { isApproved: { $ne: true }, isHidden: { $ne: true } },
  approved: { isApproved: true },
  hidden: { isHidden: true },
};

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

function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

const toItem = (r: Row) => ({
  id: r._id.toString(),
  name: r.name,
  location: r.location ?? '',
  rating: Math.min(5, Math.max(1, Math.round(r.rating ?? 5))),
  text: r.text,
  note: r.note ?? '',
  source: r.source === 'ceo' ? 'ceo' : 'visitor',
  isApproved: r.isApproved === true,
  isHidden: r.isHidden === true,
  createdAt: new Date(r.createdAt).toISOString(),
});

// A review shows in the header, footer and every public page, so refresh the whole site.
function refresh() {
  revalidatePath('/', 'layout');
  revalidatePath('/ceo/reviews-content');
}

async function readJson(req: NextRequest): Promise<unknown | NextResponse> {
  if (!(req.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) return fail(415, 'Unsupported request.');
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return fail(413, 'The request is too large.');
  const raw = await req.text();
  if (raw.length > MAX_BODY) return fail(413, 'The request is too large.');
  try {
    const body: unknown = JSON.parse(raw);
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return fail(400, 'Invalid request.');
    return body;
  } catch {
    return fail(400, 'Invalid request.');
  }
}

async function writeGuard(req: NextRequest): Promise<ApiUser | NextResponse> {
  if (!sameSite(req)) return fail(403, 'This request was not allowed.');
  const ceo = await ceoOnly();
  if (ceo instanceof NextResponse) return ceo;
  const limit = await rateLimit(`ceo-reviews:${ceo.id}`, 300, 3600);
  if (!limit.ok) return fail(429, 'Too many changes. Please wait a while.', {}, { 'Retry-After': String(limit.retryAfter) });
  return ceo;
}

/* ---------- GET ---------- */
export async function GET(req: NextRequest) {
  try {
    const ceo = await ceoOnly();
    if (ceo instanceof NextResponse) return ceo;

    const sp = req.nextUrl.searchParams;
    const tabParam = (sp.get('tab') ?? 'pending').trim();
    if (!(TABS as readonly string[]).includes(tabParam)) return fail(400, 'tab must be pending, approved or hidden.');
    const tab = tabParam as Tab;

    const page = Math.max(1, Math.min(500, parseInt(sp.get('page') ?? '', 10) || 1));
    const sizeRaw = parseInt(sp.get('pageSize') ?? '', 10);
    const pageSize = Number.isFinite(sizeRaw) ? Math.min(50, Math.max(1, sizeRaw)) : 20;

    await connectDB();
    const [rows, pending, approved, hidden] = await Promise.all([
      Review.find(FILTERS[tab]).sort({ createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean<Row[]>(),
      Review.countDocuments(FILTERS.pending),
      Review.countDocuments(FILTERS.approved),
      Review.countDocuments(FILTERS.hidden),
    ]);
    const total = tab === 'pending' ? pending : tab === 'approved' ? approved : hidden;

    return NextResponse.json(
      {
        items: rows.map(toItem),
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
        counts: { pending, approved, hidden },
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    console.error('[api/ceo/reviews] GET failed:', err);
    return fail(500, 'Could not load the reviews. Please try again.');
  }
}

/* ---------- POST: add a real review ---------- */
const clean = (v: unknown) => (typeof v === 'string' ? v.replace(CONTROL, '').trim() : '');

const addSchema = z.object({
  name: z.preprocess(clean, z.string().min(2, 'Please enter the reviewer name.').max(60, 'The name is too long.')),
  location: z.preprocess(clean, z.string().max(60, 'The city or company name is too long.')),
  rating: z.preprocess(
    (v) => (typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN),
    z.number({ invalid_type_error: 'Please choose a rating from 1 to 5.' }).int('Please choose a rating from 1 to 5.').min(1, 'Please choose a rating from 1 to 5.').max(5, 'Please choose a rating from 1 to 5.'),
  ),
  text: z.preprocess(clean, z.string().min(20, 'The review must be at least 20 characters.').max(600, 'The review is too long (maximum 600 characters).')),
  note: z.preprocess((v) => (typeof v === 'string' && NOTES.includes(v.trim()) ? v.trim() : ''), z.string()),
  permission: z.preprocess((v) => v === true, z.literal(true, { errorMap: () => ({ message: 'Please confirm that the reviewer gave permission to publish their words.' }) })),
});

export async function POST(req: NextRequest) {
  try {
    const ceo = await writeGuard(req);
    if (ceo instanceof NextResponse) return ceo;

    const body = await readJson(req);
    if (body instanceof NextResponse) return body;

    const parsed = addSchema.safeParse(body);
    if (!parsed.success) return fail(400, 'Please check the details and try again.', { fieldErrors: fieldErrorsOf(parsed.error) });
    const d = parsed.data;

    await connectDB();

    // A double click must not create two reviews.
    const duplicate = await Review.findOne({ name: d.name, text: d.text, createdAt: { $gte: new Date(Date.now() - 10 * 60 * 1000) } }).select('_id').lean();
    if (duplicate) return fail(409, 'This review was already added.');

    const created = await Review.create({
      name: d.name,
      location: d.location,
      rating: d.rating,
      text: d.text,
      note: d.note,
      isApproved: true,
      isHidden: false,
      source: 'ceo',
    });

    try {
      await audit({ actorId: ceo.id, action: 'REVIEW_ADDED', entityType: 'Review', entityId: String(created._id), details: { permissionConfirmed: true } });
    } catch (err) {
      console.error('[api/ceo/reviews] audit failed:', err);
    }
    refresh();

    return NextResponse.json(
      { review: toItem({ _id: created._id as Id, name: d.name, location: d.location, rating: d.rating, text: d.text, note: d.note, source: 'ceo', isApproved: true, isHidden: false, createdAt: new Date() }) },
      { status: 201, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    console.error('[api/ceo/reviews] POST failed:', err);
    return fail(500, 'Could not add the review. Please try again.');
  }
}

/* ---------- PATCH: publish or hide ---------- */
const patchSchema = z.object({
  id: z.string().regex(OBJECT_ID, 'That review is not valid.'),
  action: z.enum(['approve', 'hide'], { errorMap: () => ({ message: 'action must be approve or hide.' }) }),
});

export async function PATCH(req: NextRequest) {
  try {
    const ceo = await writeGuard(req);
    if (ceo instanceof NextResponse) return ceo;

    const body = await readJson(req);
    if (body instanceof NextResponse) return body;

    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) return fail(400, 'Please check the details and try again.', { fieldErrors: fieldErrorsOf(parsed.error) });
    const { id, action } = parsed.data;

    await connectDB();
    const found = await Review.findOneAndUpdate(
      { _id: id },
      { $set: action === 'approve' ? { isApproved: true, isHidden: false } : { isApproved: false, isHidden: true } },
    )
      .select('_id')
      .lean();
    if (!found) return fail(404, 'Review not found.');

    await audit({ actorId: ceo.id, action: action === 'approve' ? 'REVIEW_APPROVE' : 'REVIEW_HIDE', entityType: 'Review', entityId: id });
    refresh();
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/ceo/reviews] PATCH failed:', err);
    return fail(500, 'Could not save the change. Please try again.');
  }
}

/* ---------- DELETE ---------- */
export async function DELETE(req: NextRequest) {
  try {
    const ceo = await writeGuard(req);
    if (ceo instanceof NextResponse) return ceo;

    const id = (req.nextUrl.searchParams.get('id') ?? '').trim();
    if (!OBJECT_ID.test(id)) return fail(400, 'That review is not valid.');

    await connectDB();
    const gone = await Review.findOneAndDelete({ _id: id }).select('_id').lean();
    if (!gone) return fail(404, 'Review not found.');

    await audit({ actorId: ceo.id, action: 'REVIEW_DELETE', entityType: 'Review', entityId: id });
    refresh();
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/ceo/reviews] DELETE failed:', err);
    return fail(500, 'Could not delete the review. Please try again.');
  }
}