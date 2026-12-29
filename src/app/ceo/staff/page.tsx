import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { AlertTriangle, CheckCircle2, KeyRound, MessageCircle, UserPlus } from 'lucide-react';
import { connectDB } from '@/lib/db';
import { audit } from '@/lib/audit';
import { decrypt, encrypt } from '@/lib/crypto';
import { requireCeo } from '@/lib/rbac';
import Property from '@/models/Property';
import User from '@/models/User';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Workers / Staff' };

/* ---------- constants and helpers ---------- */
const OBJECT_ID = /^[a-f\d]{24}$/i;
const FLASH = 'pe_flash';
const FLASH_OPTIONS = {
  httpOnly: true,
  sameSite: 'strict' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/ceo/staff',
  maxAge: 120,
};
const IST_MS = 5.5 * 60 * 60 * 1000;

function startOfTodayIST(now = new Date()): Date {
  const shifted = new Date(now.getTime() + IST_MS);
  shifted.setUTCHours(0, 0, 0, 0);
  return new Date(shifted.getTime() - IST_MS);
}

const text = (v: FormDataEntryValue | null, max: number) => String(v ?? '').trim().slice(0, max);
const normalizePhone = (raw: string) => {
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
};
const validPhone = (p: string) => /^[6-9]\d{9}$/.test(p);
const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

/** Easy to read out loud: no 0/O, 1/l/I. Always has a letter and a number. */
function makeTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  for (;;) {
    const pw = Array.from({ length: 10 }, () => chars[randomInt(chars.length)]).join('');
    if (/\d/.test(pw) && /[A-Z]/.test(pw) && /[a-z]/.test(pw)) return pw;
  }
}

const isDuplicateKey = (err: unknown) => (err as { code?: number } | null)?.code === 11000;

interface Flash {
  kind: 'created' | 'reset';
  name: string;
  workerId: string;
  phone: string;
  tempPassword: string;
}

function readFlash(): Flash | null {
  const raw = cookies().get(FLASH)?.value;
  if (!raw) return null;
  try {
    const f = JSON.parse(decrypt(raw)) as Flash;
    return f && typeof f.tempPassword === 'string' ? f : null;
  } catch {
    return null;
  }
}

/* ---------- server actions (every one re-checks that the caller is the CEO) ---------- */
async function toggleActive(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const id = text(formData.get('id'), 40);
  const enable = formData.get('to') === 'enable';
  if (!OBJECT_ID.test(id)) redirect('/ceo/staff?e=INVALID');

  await connectDB();
  const worker = await User.findOneAndUpdate({ _id: id, role: 'WORKER' }, { $set: { isActive: enable } })
    .select('workerId')
    .lean<{ workerId?: string } | null>();
  if (!worker) redirect('/ceo/staff?e=NOT_FOUND');

  await audit({
    actorId: ceo.id,
    action: enable ? 'WORKER_ENABLED' : 'WORKER_DISABLED',
    entityType: 'User',
    entityId: id,
    details: { workerId: worker.workerId ?? '' },
  });
  revalidatePath('/ceo/staff');
  redirect(`/ceo/staff?ok=${enable ? 'ENABLED' : 'DISABLED'}`);
}

async function resetPassword(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const id = text(formData.get('id'), 40);
  if (!OBJECT_ID.test(id)) redirect('/ceo/staff?e=INVALID');

  const tempPassword = makeTempPassword();
  const passwordHash = await bcrypt.hash(tempPassword, 12);

  await connectDB();
  const worker = await User.findOneAndUpdate(
    { _id: id, role: 'WORKER' },
    { $set: { passwordHash, mustChangePassword: true } },
  )
    .select('name workerId phone')
    .lean<{ name: string; workerId?: string; phone?: string } | null>();
  if (!worker) redirect('/ceo/staff?e=NOT_FOUND');

  await audit({ actorId: ceo.id, action: 'WORKER_PASSWORD_RESET', entityType: 'User', entityId: id, details: { workerId: worker.workerId ?? '' } });

  const flash: Flash = { kind: 'reset', name: worker.name, workerId: worker.workerId ?? '', phone: worker.phone ?? '', tempPassword };
  cookies().set(FLASH, encrypt(JSON.stringify(flash)), FLASH_OPTIONS);
  revalidatePath('/ceo/staff');
  redirect('/ceo/staff?ok=RESET');
}

async function updateWorker(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const id = text(formData.get('id'), 40);
  const name = text(formData.get('name'), 80);
  const phone = normalizePhone(text(formData.get('phone'), 20));
  const email = text(formData.get('email'), 120).toLowerCase();

  if (!OBJECT_ID.test(id)) redirect('/ceo/staff?e=INVALID');
  if (name.length < 2) redirect('/ceo/staff?e=NAME');
  if (!validPhone(phone)) redirect('/ceo/staff?e=PHONE');
  if (email && !validEmail(email)) redirect('/ceo/staff?e=EMAIL');

  await connectDB();
  const clash = await User.findOne({
    _id: { $ne: id },
    $or: [{ phone }, ...(email ? [{ email }] : [])],
  }).select('_id').lean();
  if (clash) redirect('/ceo/staff?e=DUP');

  let duplicate = false;
  let matched = 0;
  try {
    const res = await User.updateOne(
      { _id: id, role: 'WORKER' },
      email ? { $set: { name, phone, email } } : { $set: { name, phone }, $unset: { email: 1 } },
    );
    matched = res.matchedCount;
  } catch (err) {
    if (isDuplicateKey(err)) duplicate = true;
    else throw err;
  }
  if (duplicate) redirect('/ceo/staff?e=DUP');
  if (!matched) redirect('/ceo/staff?e=NOT_FOUND');

  await audit({ actorId: ceo.id, action: 'WORKER_UPDATED', entityType: 'User', entityId: id });
  revalidatePath('/ceo/staff');
  redirect('/ceo/staff?ok=UPDATED');
}

async function dismissFlash() {
  'use server';
  await requireCeo();
  cookies().set(FLASH, '', { ...FLASH_OPTIONS, maxAge: 0 });
  redirect('/ceo/staff');
}

/* ---------- page ---------- */
const OK: Record<string, string> = {
  CREATED: 'Worker account created.',
  RESET: 'Password reset. Share the new temporary password below.',
  ENABLED: 'Account enabled. The worker can log in again.',
  DISABLED: 'Account disabled. The worker is blocked immediately.',
  UPDATED: 'Worker details updated.',
};
const ERR: Record<string, string> = {
  INVALID: 'That request was not valid.',
  NOT_FOUND: 'Worker not found.',
  NAME: 'Please enter the worker name (at least 2 characters).',
  PHONE: 'Enter a valid 10-digit mobile number.',
  EMAIL: 'Enter a valid email address.',
  DUP: 'Another account already uses this mobile number or email.',
};

type Search = { [key: string]: string | string[] | undefined };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

interface RawWorker {
  _id: { toString(): string };
  name: string;
  email?: string;
  phone?: string;
  workerId?: string;
  isActive?: boolean;
  createdAt: Date;
}

export default async function StaffPage({ searchParams }: { searchParams: Search }) {
  await requireCeo();
  await connectDB();

  const workers = await User.find({ role: 'WORKER' })
    .select('name email phone workerId isActive createdAt')
    .sort({ createdAt: -1 })
    .limit(300)
    .lean<RawWorker[]>();

  const ids = workers.map((w) => w._id);
  const [byStatus, todayRows] = ids.length
    ? await Promise.all([
        Property.aggregate<{ _id: { w: { toString(): string }; s: string }; n: number }>([
          { $match: { submittedBy: { $in: ids }, status: { $ne: 'DRAFT' } } },
          { $group: { _id: { w: '$submittedBy', s: '$status' }, n: { $sum: 1 } } },
        ]),
        Property.aggregate<{ _id: { toString(): string }; n: number }>([
          { $match: { submittedBy: { $in: ids }, status: { $ne: 'DRAFT' }, submittedAt: { $gte: startOfTodayIST() } } },
          { $group: { _id: '$submittedBy', n: { $sum: 1 } } },
        ]),
      ])
    : [[], []];

  const statusCount = new Map(byStatus.map((r) => [`${r._id.w}:${r._id.s}`, r.n]));
  const todayCount = new Map(todayRows.map((r) => [String(r._id), r.n]));

  const rows = workers.map((w) => {
    const id = w._id.toString();
    const get = (s: string) => statusCount.get(`${id}:${s}`) ?? 0;
    const approved = get('APPROVED');
    const rejected = get('REJECTED');
    const total = approved + rejected + get('PENDING') + get('NEEDS_CORRECTION');
    return {
      id,
      name: w.name,
      email: w.email ?? '',
      phone: w.phone ?? '',
      workerId: w.workerId ?? '',
      active: w.isActive !== false,
      today: todayCount.get(id) ?? 0,
      total,
      rate: approved + rejected > 0 ? `${Math.round((approved / (approved + rejected)) * 100)}%` : '-',
      since: new Date(w.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }),
    };
  });

  const flash = readFlash();
  const okMsg = OK[one(searchParams.ok)];
  const errMsg = ERR[one(searchParams.e)];
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? '').replace(/\/$/, '');
  const waText = flash
    ? `Hello ${flash.name}, your Prime Estates worker account is ready.\nLogin: ${site}/login\nMobile: ${flash.phone}\nTemporary password: ${flash.tempPassword}\nYou will be asked to set a new password after you log in.`
    : '';

  return (
    <>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl">Workers / Staff</h1>
          <p className="mt-1 text-sm text-slate-600">
            {rows.length} {rows.length === 1 ? 'worker' : 'workers'}. Workers cannot sign up themselves. Only you create their accounts.
          </p>
        </div>
        <Link href="/ceo/staff/new" className="btn-gold"><UserPlus className="h-4 w-4" /> Add worker</Link>
      </div>

      {okMsg && (
        <p className="mb-6 flex items-center gap-3 rounded-2xl border border-teal-500/30 bg-teal-500/5 px-5 py-3 text-sm text-teal-700" role="status">
          <CheckCircle2 className="h-5 w-5 shrink-0" /> {okMsg}
        </p>
      )}
      {errMsg && (
        <p className="mb-6 flex items-center gap-3 rounded-2xl border border-coral-500/40 bg-coral-500/10 px-5 py-3 text-sm text-coral-700" role="alert">
          <AlertTriangle className="h-5 w-5 shrink-0" /> {errMsg}
        </p>
      )}

      {/* One-time credentials */}
      {flash && (
        <section className="mb-8 rounded-2xl border-2 border-gold-400 bg-gold-50 p-6" aria-label="Temporary password">
          <h2 className="flex items-center gap-2 font-display text-xl text-gold-900"><KeyRound className="h-5 w-5" /> {flash.kind === 'created' ? 'Account created' : 'New temporary password'}</h2>
          <p className="mt-1 text-sm text-gold-900/80">
            Share this with <strong>{flash.name}</strong> now. It is shown only on this page, and the worker must change it at the first login.
          </p>
          <dl className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-white px-4 py-3"><dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Worker ID</dt><dd className="mt-1 font-mono font-semibold text-navy-900">{flash.workerId || '-'}</dd></div>
            <div className="rounded-xl bg-white px-4 py-3"><dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Login (mobile)</dt><dd className="mt-1 font-mono font-semibold text-navy-900">{flash.phone || '-'}</dd></div>
            <div className="rounded-xl bg-white px-4 py-3"><dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Temporary password</dt><dd className="mt-1 select-all font-mono text-lg font-bold text-coral-600">{flash.tempPassword}</dd></div>
          </dl>
          <div className="mt-5 flex flex-wrap gap-3">
            {flash.phone ? (
              <a href={`https://wa.me/91${flash.phone}?text=${encodeURIComponent(waText)}`} target="_blank" rel="noopener noreferrer" className="btn bg-[#25D366] text-white hover:brightness-95">
                <MessageCircle className="h-4 w-4" /> Send on WhatsApp
              </a>
            ) : null}
            <form action={dismissFlash}>
              <button type="submit" className="btn-outline">I have noted it. Hide this</button>
            </form>
          </div>
        </section>
      )}

      {rows.length === 0 ? (
        <div className="card px-6 py-16 text-center">
          <UserPlus className="mx-auto h-10 w-10 text-navy-300" />
          <h2 className="mt-4 font-display text-xl">No workers yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">Create the first worker account. They will use it to add properties for your approval.</p>
          <Link href="/ceo/staff/new" className="btn-gold mt-6">Add worker</Link>
        </div>
      ) : (
        <ul className="space-y-4">
          {rows.map((w) => (
            <li key={w.id} className="card p-5">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
                <div className="flex min-w-[220px] flex-1 items-center gap-4">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-navy-gradient font-display text-xl text-gold-300">{w.name.charAt(0).toUpperCase()}</span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-navy-900">{w.name}</p>
                    <p className="truncate text-xs text-slate-500">{w.workerId || 'No ID'} | {w.phone || 'No mobile'}{w.email ? ` | ${w.email}` : ''}</p>
                    <p className="text-[11px] text-slate-400">Added {w.since}</p>
                  </div>
                </div>

                <dl className="flex gap-6 text-center">
                  <div><dd className="font-display text-xl font-semibold text-navy-900">{w.today}</dd><dt className="text-[11px] text-slate-500">Today</dt></div>
                  <div><dd className="font-display text-xl font-semibold text-navy-900">{w.total}</dd><dt className="text-[11px] text-slate-500">Submitted</dt></div>
                  <div><dd className="font-display text-xl font-semibold text-navy-900">{w.rate}</dd><dt className="text-[11px] text-slate-500">Approved</dt></div>
                </dl>

                <span className={`badge ${w.active ? 'bg-emerald-500 text-white' : 'bg-coral-500 text-white'}`}>{w.active ? 'Active' : 'Disabled'}</span>
              </div>

              <details className="mt-4 border-t border-navy-100 pt-4">
                <summary className="cursor-pointer text-sm font-semibold text-navy-800 hover:underline">Manage account</summary>
                <div className="mt-5 grid gap-8 lg:grid-cols-[1fr_320px]">
                  <form action={updateWorker} className="space-y-3">
                    <input type="hidden" name="id" value={w.id} />
                    <h3 className="font-display text-base">Edit details</h3>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div><label className="label" htmlFor={`n-${w.id}`}>Full name</label><input id={`n-${w.id}`} name="name" defaultValue={w.name} required minLength={2} maxLength={80} className="input" /></div>
                      <div><label className="label" htmlFor={`p-${w.id}`}>Mobile</label><input id={`p-${w.id}`} name="phone" defaultValue={w.phone} required inputMode="tel" className="input" /></div>
                      <div><label className="label" htmlFor={`e-${w.id}`}>Email (optional)</label><input id={`e-${w.id}`} name="email" type="email" defaultValue={w.email} maxLength={120} className="input" /></div>
                    </div>
                    <button type="submit" className="btn-primary btn-sm">Save changes</button>
                  </form>

                  <div className="space-y-3">
                    <details className="rounded-xl border border-navy-100 p-3">
                      <summary className="cursor-pointer text-sm font-semibold text-navy-800">Reset password</summary>
                      <p className="mt-2 text-xs text-slate-600">Creates a new temporary password. The old one stops working. The worker must change it at the next login.</p>
                      <form action={resetPassword} className="mt-3"><input type="hidden" name="id" value={w.id} /><button type="submit" className="btn-outline btn-sm">Yes, reset password</button></form>
                    </details>

                    <details className="rounded-xl border border-navy-100 p-3">
                      <summary className="cursor-pointer text-sm font-semibold text-navy-800">{w.active ? 'Disable account' : 'Enable account'}</summary>
                      <p className="mt-2 text-xs text-slate-600">
                        {w.active ? 'The worker is blocked at once and cannot log in. Their records stay safe.' : 'The worker will be able to log in again.'}
                      </p>
                      <form action={toggleActive} className="mt-3">
                        <input type="hidden" name="id" value={w.id} />
                        <input type="hidden" name="to" value={w.active ? 'disable' : 'enable'} />
                        <button type="submit" className={w.active ? 'btn-danger btn-sm' : 'btn-primary btn-sm'}>{w.active ? 'Yes, disable' : 'Yes, enable'}</button>
                      </form>
                    </details>
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}