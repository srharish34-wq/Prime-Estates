import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { audit } from '@/lib/audit';
import { connectDB } from '@/lib/db';
import { rateLimit } from '@/lib/rate-limit';
import { requireApiRole, type ApiUser } from '@/lib/rbac';
import Counter from '@/models/Counter';
import Property from '@/models/Property';
import User from '@/models/User';

/**
 * CEO only.
 *   GET   -> every worker with simple numbers:                          { items }
 *   POST  -> create a worker { name, phone, email? }                    { worker, tempPassword }   (shown once)
 *   PATCH -> { action:'update', id, name, phone, email? }               { ok }
 *            { action:'resetPassword', id }                             { ok, tempPassword, ... } (shown once)
 *            { action:'setActive', id, active:boolean }                 { ok, isActive }
 * Errors are answered as { error, fieldErrors? }.
 *
 * Disabling a worker blocks them at once, because every worker route re-checks the database.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY = 2_000;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const IST_MS = 5.5 * 60 * 60 * 1000;

type Id = { toString(): string };
type StatusRow = { _id: { w: Id; s: string }; n: number };
type TodayRow = { _id: Id; n: number };
interface RawWorker {
  _id: Id;
  name: string;
  email?: string;
  phone?: string;
  workerId?: string;
  isActive?: boolean;
  createdAt: Date;
}

/* ---------- helpers ---------- */
function fail(status: number, error: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  return NextResponse.json({ error, ...extra }, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

/** A cross-site POST always carries an Origin header. If it is not this site, refuse. */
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

/** The caller must be an active CEO right now (checked in the database, not just the login cookie). */
async function ceoOnly(): Promise<ApiUser | NextResponse> {
  const user = await requireApiRole('CEO');
  return user ?? fail(401, 'Please log in again.');
}

const clean = (v: unknown) => (typeof v === 'string' ? v.replace(CONTROL, '').trim() : '');

function normalizePhone(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return d.slice(2);
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  return d;
}

function startOfTodayIST(now = new Date()): Date {
  const shifted = new Date(now.getTime() + IST_MS);
  shifted.setUTCHours(0, 0, 0, 0);
  return new Date(shifted.getTime() - IST_MS);
}

/** Easy to read out loud: no 0/O and no 1/l/I. Always has a capital, a small letter and a number. */
function makeTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  for (;;) {
    const pw = Array.from({ length: 10 }, () => chars[randomInt(chars.length)]).join('');
    if (/\d/.test(pw) && /[A-Z]/.test(pw) && /[a-z]/.test(pw)) return pw;
  }
}

const isDuplicateKey = (err: unknown) => (err as { code?: number } | null)?.code === 11000;

function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!out[key]) out[key] = issue.message;
  }
  return out;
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

/* ---------- validation ---------- */
const idField = z.string().regex(/^[a-f\d]{24}$/i, 'That worker is not valid.');

const person = {
  name: z.preprocess(clean, z.string().min(2, 'Please enter the worker name (at least 2 characters).').max(80, 'The name is too long.')),
  phone: z.preprocess(
    (v) => (typeof v === 'string' ? normalizePhone(v) : ''),
    z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number.'),
  ),
  email: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim().toLowerCase() : ''),
    z.string().max(120, 'The email is too long.').refine((v) => v === '' || EMAIL.test(v), 'Enter a valid email address.'),
  ),
};

const createSchema = z.object(person);

const patchSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('update'), id: idField, ...person }),
  z.object({ action: z.literal('resetPassword'), id: idField }),
  z.object({ action: z.literal('setActive'), id: idField, active: z.boolean({ invalid_type_error: 'active must be true or false.' }) }),
]);

/* ---------- GET ---------- */
export async function GET() {
  try {
    const ceo = await ceoOnly();
    if (ceo instanceof NextResponse) return ceo;

    const limit = await rateLimit(`ceo-staff:${ceo.id}`, 120, 60);
    if (!limit.ok) return fail(429, 'Too many requests. Please wait a moment.', {}, { 'Retry-After': String(limit.retryAfter) });

    await connectDB();
    const workers = await User.find({ role: 'WORKER' })
      .select('name email phone workerId isActive createdAt') // never the password
      .sort({ createdAt: -1 })
      .limit(300)
      .lean<RawWorker[]>();

    const ids = workers.map((w) => w._id);
    const [byStatus, todayRows]: [StatusRow[], TodayRow[]] = ids.length
      ? await Promise.all([
          Property.aggregate<StatusRow>([
            { $match: { submittedBy: { $in: ids }, status: { $ne: 'DRAFT' } } },
            { $group: { _id: { w: '$submittedBy', s: '$status' }, n: { $sum: 1 } } },
          ]),
          Property.aggregate<TodayRow>([
            { $match: { submittedBy: { $in: ids }, status: { $ne: 'DRAFT' }, submittedAt: { $gte: startOfTodayIST() } } },
            { $group: { _id: '$submittedBy', n: { $sum: 1 } } },
          ]),
        ])
      : [[], []];

    const statusCount = new Map(byStatus.map((r) => [`${r._id.w}:${r._id.s}`, r.n]));
    const todayCount = new Map(todayRows.map((r) => [String(r._id), r.n]));

    const items = workers.map((w) => {
      const id = w._id.toString();
      const get = (s: string) => statusCount.get(`${id}:${s}`) ?? 0;
      const approved = get('APPROVED');
      const rejected = get('REJECTED');
      const pending = get('PENDING');
      const needsCorrection = get('NEEDS_CORRECTION');
      return {
        id,
        workerId: w.workerId ?? '',
        name: w.name,
        phone: w.phone ?? '',
        email: w.email ?? '',
        isActive: w.isActive !== false,
        createdAt: new Date(w.createdAt).toISOString(),
        submittedToday: todayCount.get(id) ?? 0,
        submitted: approved + rejected + pending + needsCorrection,
        approved,
        rejected,
        pending,
        needsCorrection,
        approvalRate: approved + rejected > 0 ? Math.round((approved / (approved + rejected)) * 100) : null,
      };
    });

    return NextResponse.json({ items }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/ceo/staff] GET failed:', err);
    return fail(500, 'Could not load the workers. Please try again.');
  }
}

/* ---------- POST: create a worker ---------- */
export async function POST(req: NextRequest) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');
    const ceo = await ceoOnly();
    if (ceo instanceof NextResponse) return ceo;

    const body = await readJson(req);
    if (body instanceof NextResponse) return body;

    const limit = await rateLimit(`ceo-staff-write:${ceo.id}`, 60, 3600);
    if (!limit.ok) return fail(429, 'Too many changes. Please wait a while.', {}, { 'Retry-After': String(limit.retryAfter) });

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return fail(400, 'Please check the details and try again.', { fieldErrors: fieldErrorsOf(parsed.error) });
    const { name, phone, email } = parsed.data;

    await connectDB();

    const clash = await User.findOne({ $or: [{ phone }, ...(email ? [{ email }] : [])] })
      .select('phone email')
      .lean<{ phone?: string; email?: string } | null>();
    if (clash) {
      const key = clash.phone === phone ? 'phone' : 'email';
      return fail(409, 'An account with this mobile number or email already exists.', {
        fieldErrors: { [key]: 'An account with this mobile number or email already exists.' },
      });
    }

    const tempPassword = makeTempPassword();
    const passwordHash = await bcrypt.hash(tempPassword, 12);

    const counter = await Counter.findOneAndUpdate({ _id: 'worker' }, { $inc: { seq: 1 } }, { upsert: true, new: true }).lean<{ seq: number } | null>();
    if (!counter) throw new Error('Could not generate a worker ID.');
    const workerId = `W-${String(counter.seq).padStart(3, '0')}`;

    let created;
    try {
      created = await User.create({
        name,
        phone,
        ...(email ? { email } : {}),
        passwordHash,
        role: 'WORKER',
        workerId,
        isActive: true,
        mustChangePassword: true,
      });
    } catch (err) {
      if (isDuplicateKey(err)) return fail(409, 'An account with this mobile number or email already exists.');
      throw err;
    }
    const id = String(created._id);

    // The account exists now. A logging problem must not hide the password the CEO needs to hand over.
    try {
      await audit({ actorId: ceo.id, action: 'WORKER_CREATED', entityType: 'User', entityId: id, details: { workerId } });
    } catch (err) {
      console.error('[api/ceo/staff] audit failed:', err);
    }

    // The temporary password is returned this one time and is never stored in readable form or logged.
    return NextResponse.json({ worker: { id, workerId, name, phone, email }, tempPassword }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/ceo/staff] POST failed:', err);
    return fail(500, 'Could not create the worker. Please try again.');
  }
}

/* ---------- PATCH: edit, reset password, enable or disable ---------- */
export async function PATCH(req: NextRequest) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');
    const ceo = await ceoOnly();
    if (ceo instanceof NextResponse) return ceo;

    const body = await readJson(req);
    if (body instanceof NextResponse) return body;

    const limit = await rateLimit(`ceo-staff-write:${ceo.id}`, 60, 3600);
    if (!limit.ok) return fail(429, 'Too many changes. Please wait a while.', {}, { 'Retry-After': String(limit.retryAfter) });

    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) return fail(400, 'Please check the details and try again.', { fieldErrors: fieldErrorsOf(parsed.error) });
    const d = parsed.data;

    await connectDB();

    if (d.action === 'setActive') {
      const worker = await User.findOneAndUpdate({ _id: d.id, role: 'WORKER' }, { $set: { isActive: d.active } })
        .select('workerId')
        .lean<{ workerId?: string } | null>();
      if (!worker) return fail(404, 'Worker not found.');
      await audit({
        actorId: ceo.id,
        action: d.active ? 'WORKER_ENABLED' : 'WORKER_DISABLED',
        entityType: 'User',
        entityId: d.id,
        details: { workerId: worker.workerId ?? '' },
      });
      return NextResponse.json({ ok: true, isActive: d.active }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (d.action === 'resetPassword') {
      const tempPassword = makeTempPassword();
      const passwordHash = await bcrypt.hash(tempPassword, 12);
      const worker = await User.findOneAndUpdate({ _id: d.id, role: 'WORKER' }, { $set: { passwordHash, mustChangePassword: true } })
        .select('name workerId phone')
        .lean<{ name: string; workerId?: string; phone?: string } | null>();
      if (!worker) return fail(404, 'Worker not found.');

      try {
        await audit({ actorId: ceo.id, action: 'WORKER_PASSWORD_RESET', entityType: 'User', entityId: d.id, details: { workerId: worker.workerId ?? '' } });
      } catch (err) {
        console.error('[api/ceo/staff] audit failed:', err);
      }
      return NextResponse.json(
        { ok: true, tempPassword, name: worker.name, workerId: worker.workerId ?? '', phone: worker.phone ?? '' },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    }

    // action === 'update'
    const clash = await User.findOne({ _id: { $ne: d.id }, $or: [{ phone: d.phone }, ...(d.email ? [{ email: d.email }] : [])] })
      .select('phone email')
      .lean<{ phone?: string; email?: string } | null>();
    if (clash) {
      const key = clash.phone === d.phone ? 'phone' : 'email';
      return fail(409, 'Another account already uses this mobile number or email.', {
        fieldErrors: { [key]: 'Another account already uses this mobile number or email.' },
      });
    }

    let matched = 0;
    try {
      const res = await User.updateOne(
        { _id: d.id, role: 'WORKER' },
        d.email ? { $set: { name: d.name, phone: d.phone, email: d.email } } : { $set: { name: d.name, phone: d.phone }, $unset: { email: 1 } },
      );
      matched = res.matchedCount;
    } catch (err) {
      if (isDuplicateKey(err)) return fail(409, 'Another account already uses this mobile number or email.');
      throw err;
    }
    if (!matched) return fail(404, 'Worker not found.');

    await audit({ actorId: ceo.id, action: 'WORKER_UPDATED', entityType: 'User', entityId: d.id });
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/ceo/staff] PATCH failed:', err);
    return fail(500, 'Could not save the change. Please try again.');
  }
}