import { NextRequest, NextResponse } from 'next/server';
import type { Model } from 'mongoose';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { audit } from '@/lib/audit';
import { connectDB } from '@/lib/db';
import { rateLimit } from '@/lib/rate-limit';
import { requireApiRole, type ApiUser } from '@/lib/rbac';
import Enquiry from '@/models/Enquiry';
import JvLead from '@/models/JvLead';

/**
 * CEO only. Everything visitors send from the website.
 *   GET    ?tab=enquiries|jv &status=NEW|CONTACTED|CLOSED &q=... &page=1 &pageSize=20
 *            -> { items, total, page, pageSize, totalPages, counts, newCounts }
 *   PATCH  { tab, id, status?, assignedTo?, notes? }   -> { ok, lead }
 *   DELETE ?tab=enquiries|jv &id=<lead id>             -> { ok }        (use for spam)
 * Errors are answered as { error, fieldErrors? }.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY = 4_000;
const OBJECT_ID = /^[a-f\d]{24}$/i;
const STATUSES = ['NEW', 'CONTACTED', 'CLOSED'] as const;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

type Tab = 'enquiries' | 'jv';
type Id = { toString(): string };
type AnyModel = Model<Record<string, unknown>>;
const modelFor = (tab: Tab) => (tab === 'jv' ? JvLead : Enquiry) as unknown as AnyModel;
const entityFor = (tab: Tab) => (tab === 'jv' ? 'JvLead' : 'Enquiry');

interface Lead {
  _id: Id;
  name: string;
  phone?: string;
  email?: string;
  message?: string;
  status?: string;
  assignedTo?: string;
  notes?: string;
  createdAt: Date;
  // enquiries
  source?: string;
  interest?: string;
  propertyId?: string;
  propertyTitle?: string;
  // joint venture
  company?: string;
  state?: string;
  district?: string;
  city?: string;
  landSize?: number | null;
  landSizeUnit?: string;
  proposalType?: string;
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

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

function toItem(tab: Tab, d: Lead) {
  const base = {
    id: d._id.toString(),
    name: d.name,
    phone: d.phone ?? '',
    email: d.email ?? '',
    message: d.message ?? '',
    status: d.status ?? 'NEW',
    assignedTo: d.assignedTo ?? '',
    notes: d.notes ?? '',
    createdAt: new Date(d.createdAt).toISOString(),
  };
  if (tab === 'jv') {
    return {
      ...base,
      company: d.company ?? '',
      state: d.state ?? '',
      district: d.district ?? '',
      city: d.city ?? '',
      landSize: d.landSize ?? null,
      landSizeUnit: d.landSizeUnit ?? '',
      proposalType: d.proposalType ?? '',
    };
  }
  return { ...base, source: d.source ?? '', interest: d.interest ?? '', propertyId: d.propertyId ?? '', propertyTitle: d.propertyTitle ?? '' };
}

function refresh() {
  revalidatePath('/ceo/leads');
  revalidatePath('/ceo');
}

/* ---------- GET ---------- */
export async function GET(req: NextRequest) {
  try {
    const ceo = await ceoOnly();
    if (ceo instanceof NextResponse) return ceo;

    const limit = await rateLimit(`ceo-leads:${ceo.id}`, 240, 60);
    if (!limit.ok) return fail(429, 'Too many requests. Please wait a moment.', {}, { 'Retry-After': String(limit.retryAfter) });

    const sp = req.nextUrl.searchParams;
    const get = (k: string) => (sp.get(k) ?? '').trim();

    const tabParam = get('tab');
    if (tabParam && tabParam !== 'enquiries' && tabParam !== 'jv') return fail(400, 'tab must be enquiries or jv.');
    const tab: Tab = tabParam === 'jv' ? 'jv' : 'enquiries';

    const statusRaw = get('status').toUpperCase();
    const status = (STATUSES as readonly string[]).includes(statusRaw) ? statusRaw : '';
    const q = get('q').slice(0, 60);
    const page = Math.max(1, Math.min(500, parseInt(get('page'), 10) || 1));
    const sizeRaw = parseInt(get('pageSize'), 10);
    const pageSize = Number.isFinite(sizeRaw) ? Math.min(50, Math.max(1, sizeRaw)) : 20;

    const filter: Record<string, unknown> = {};
    if (status) filter.status = status;
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i');
      filter.$or = [{ name: rx }, { phone: rx }, { email: rx }, { message: rx }];
    }

    await connectDB();
    const Model = modelFor(tab);
    const [rows, total, statusRows, newEnquiries, newJv] = await Promise.all([
      Model.find(filter).sort({ createdAt: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean<Lead[]>(),
      Model.countDocuments(filter),
      Model.aggregate<{ _id: string; n: number }>([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
      Enquiry.countDocuments({ status: 'NEW' }),
      JvLead.countDocuments({ status: 'NEW' }),
    ]);

    const counts: Record<string, number> = { NEW: 0, CONTACTED: 0, CLOSED: 0 };
    for (const r of statusRows) if (r._id in counts) counts[r._id] = r.n;

    return NextResponse.json(
      {
        items: rows.map((d) => toItem(tab, d)),
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
        counts,
        newCounts: { enquiries: newEnquiries, jv: newJv },
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    console.error('[api/ceo/leads] GET failed:', err);
    return fail(500, 'Could not load the leads. Please try again.');
  }
}

/* ---------- PATCH ---------- */
const optText = (max: number, msg: string) =>
  z.preprocess((v) => (v === undefined || v === null ? undefined : typeof v === 'string' ? v.replace(CONTROL, '').trim() : ''), z.string().max(max, msg).optional());

const patchSchema = z
  .object({
    tab: z.enum(['enquiries', 'jv'], { errorMap: () => ({ message: 'tab must be enquiries or jv.' }) }),
    id: z.string().regex(OBJECT_ID, 'That lead is not valid.'),
    status: z.preprocess((v) => (typeof v === 'string' ? v.trim().toUpperCase() : v), z.enum(STATUSES, { errorMap: () => ({ message: 'Choose New, Contacted or Closed.' }) }).optional()),
    assignedTo: optText(60, 'The name is too long (maximum 60 characters).'),
    notes: optText(1000, 'The notes are too long (maximum 1000 characters).'),
  })
  .refine((d) => d.status !== undefined || d.assignedTo !== undefined || d.notes !== undefined, { message: 'There is nothing to change.', path: ['form'] });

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

    const limit = await rateLimit(`ceo-leads-write:${ceo.id}`, 600, 3600);
    if (!limit.ok) return fail(429, 'Too many changes. Please wait a while.', {}, { 'Retry-After': String(limit.retryAfter) });

    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) return fail(400, 'Please check the details and try again.', { fieldErrors: fieldErrorsOf(parsed.error) });
    const d = parsed.data;

    const set: Record<string, unknown> = {};
    if (d.status !== undefined) set.status = d.status;
    if (d.assignedTo !== undefined) set.assignedTo = d.assignedTo;
    if (d.notes !== undefined) set.notes = d.notes;

    await connectDB();
    const updated = await modelFor(d.tab).findOneAndUpdate({ _id: d.id }, { $set: set }, { new: true }).lean<Lead | null>();
    if (!updated) return fail(404, 'Lead not found.');

    try {
      await audit({ actorId: ceo.id, action: 'LEAD_UPDATED', entityType: entityFor(d.tab), entityId: d.id, details: d.status ? { status: d.status } : undefined });
    } catch (err) {
      console.error('[api/ceo/leads] audit failed:', err);
    }
    refresh();
    return NextResponse.json({ ok: true, lead: toItem(d.tab, updated) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/ceo/leads] PATCH failed:', err);
    return fail(500, 'Could not save the change. Please try again.');
  }
}

/* ---------- DELETE ---------- */
export async function DELETE(req: NextRequest) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');
    const ceo = await ceoOnly();
    if (ceo instanceof NextResponse) return ceo;

    const limit = await rateLimit(`ceo-leads-write:${ceo.id}`, 600, 3600);
    if (!limit.ok) return fail(429, 'Too many changes. Please wait a while.', {}, { 'Retry-After': String(limit.retryAfter) });

    const tab = req.nextUrl.searchParams.get('tab');
    const id = (req.nextUrl.searchParams.get('id') ?? '').trim();
    if (tab !== 'enquiries' && tab !== 'jv') return fail(400, 'tab must be enquiries or jv.');
    if (!OBJECT_ID.test(id)) return fail(400, 'That lead is not valid.');

    await connectDB();
    const gone = await modelFor(tab).findOneAndDelete({ _id: id }).select('_id').lean();
    if (!gone) return fail(404, 'Lead not found.');

    await audit({ actorId: ceo.id, action: 'LEAD_DELETED', entityType: entityFor(tab), entityId: id });
    refresh();
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/ceo/leads] DELETE failed:', err);
    return fail(500, 'Could not delete the lead. Please try again.');
  }
}