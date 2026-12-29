import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { AlertTriangle, KeyRound, ShieldCheck, UserPlus } from 'lucide-react';
import { connectDB } from '@/lib/db';
import { audit } from '@/lib/audit';
import { encrypt } from '@/lib/crypto';
import { requireCeo } from '@/lib/rbac';
import Counter from '@/models/Counter';
import User from '@/models/User';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Add worker' };

const FLASH = 'pe_flash';
const FLASH_OPTIONS = {
  httpOnly: true,
  sameSite: 'strict' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/ceo/staff',
  maxAge: 120,
};

const text = (v: FormDataEntryValue | null, max: number) => String(v ?? '').trim().slice(0, max);
const normalizePhone = (raw: string) => {
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
};
const validPhone = (p: string) => /^[6-9]\d{9}$/.test(p);
const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
const isDuplicateKey = (err: unknown) => (err as { code?: number } | null)?.code === 11000;

function makeTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  for (;;) {
    const pw = Array.from({ length: 10 }, () => chars[randomInt(chars.length)]).join('');
    if (/\d/.test(pw) && /[A-Z]/.test(pw) && /[a-z]/.test(pw)) return pw;
  }
}

/* ---------- server action ---------- */
async function createWorker(formData: FormData) {
  'use server';
  const ceo = await requireCeo();

  const name = text(formData.get('name'), 80);
  const rawPhone = text(formData.get('phone'), 20);
  const phone = normalizePhone(rawPhone);
  const email = text(formData.get('email'), 120).toLowerCase();

  // On a mistake, return to the form with what was typed (never a password).
  const back = (code: string): never =>
    redirect(`/ceo/staff/new?${new URLSearchParams({ e: code, name, phone: rawPhone, email }).toString()}`);

  if (name.length < 2) back('NAME');
  if (!validPhone(phone)) back('PHONE');
  if (email && !validEmail(email)) back('EMAIL');

  await connectDB();
  const clash = await User.findOne({ $or: [{ phone }, ...(email ? [{ email }] : [])] }).select('_id').lean();
  if (clash) back('DUP');

  const tempPassword = makeTempPassword();
  const passwordHash = await bcrypt.hash(tempPassword, 12);

  const counter = await Counter.findOneAndUpdate(
    { _id: 'worker' },
    { $inc: { seq: 1 } },
    { upsert: true, new: true },
  ).lean<{ seq: number } | null>();
  if (!counter) throw new Error('Could not generate a worker ID.');
  const workerId = `W-${String(counter.seq).padStart(3, '0')}`;

  let duplicate = false;
  let createdId = '';
  try {
    const created = await User.create({
      name,
      phone,
      ...(email ? { email } : {}),
      passwordHash,
      role: 'WORKER',
      workerId,
      isActive: true,
      mustChangePassword: true,
    });
    createdId = String(created._id);
  } catch (err) {
    if (isDuplicateKey(err)) duplicate = true;
    else throw err;
  }
  if (duplicate) back('DUP');

  await audit({ actorId: ceo.id, action: 'WORKER_CREATED', entityType: 'User', entityId: createdId, details: { workerId } });

  // The temporary password is shown once on the staff page, then forgotten.
  cookies().set(FLASH, encrypt(JSON.stringify({ kind: 'created', name, workerId, phone, tempPassword })), FLASH_OPTIONS);
  revalidatePath('/ceo/staff');
  redirect('/ceo/staff?ok=CREATED');
}

/* ---------- page ---------- */
const ERR: Record<string, string> = {
  NAME: 'Please enter the worker name (at least 2 characters).',
  PHONE: 'Enter a valid 10-digit mobile number.',
  EMAIL: 'Enter a valid email address.',
  DUP: 'An account with this mobile number or email already exists.',
};

type Search = { [key: string]: string | string[] | undefined };
const one = (v: string | string[] | undefined, max: number) => ((Array.isArray(v) ? v[0] : v) ?? '').slice(0, max);

export default async function NewWorkerPage({ searchParams }: { searchParams: Search }) {
  await requireCeo();

  const error = ERR[one(searchParams.e, 10)];
  const name = one(searchParams.name, 80);
  const phone = one(searchParams.phone, 20);
  const email = one(searchParams.email, 120);

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-4 text-xs text-slate-500">
        <Link href="/ceo/staff" className="hover:text-navy-900">Workers / Staff</Link> <span aria-hidden="true">/</span>{' '}
        <span className="text-navy-900">Add worker</span>
      </nav>

      <div className="mb-8">
        <h1 className="font-display text-3xl">Add a worker</h1>
        <p className="mt-1 text-sm text-slate-600">Create an account for a field worker. They log in at the normal login page.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <form action={createWorker} className="card space-y-5 p-6 sm:p-8">
          {error && (
            <p className="flex items-center gap-3 rounded-xl bg-coral-500/10 px-4 py-3 text-sm text-coral-700" role="alert">
              <AlertTriangle className="h-5 w-5 shrink-0" /> {error}
            </p>
          )}

          <div>
            <label className="label" htmlFor="name">Full name <span className="text-coral-500">*</span></label>
            <input id="name" name="name" defaultValue={name} required minLength={2} maxLength={80} autoComplete="off" className="input" />
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="phone">Mobile number <span className="text-coral-500">*</span></label>
              <input id="phone" name="phone" defaultValue={phone} required inputMode="tel" autoComplete="off" placeholder="98765 43210" className="input" />
              <p className="mt-1 text-xs text-slate-500">The worker can log in with this number.</p>
            </div>
            <div>
              <label className="label" htmlFor="email">Email (optional)</label>
              <input id="email" name="email" type="email" defaultValue={email} maxLength={120} autoComplete="off" className="input" />
            </div>
          </div>

          <div className="rounded-xl bg-mist px-4 py-3 text-xs text-slate-600">
            <p className="flex items-center gap-2 font-semibold text-navy-800"><KeyRound className="h-4 w-4 text-gold-600" /> Worker ID and password</p>
            <p className="mt-1">The worker ID (for example W-015) and a temporary password are created automatically and shown to you once after saving.</p>
          </div>

          <div className="flex flex-wrap gap-3">
            <button type="submit" className="btn-gold"><UserPlus className="h-4 w-4" /> Create account</button>
            <Link href="/ceo/staff" className="btn-outline">Cancel</Link>
          </div>
        </form>

        <aside className="card h-fit p-6">
          <h2 className="flex items-center gap-2 font-display text-base"><ShieldCheck className="h-4 w-4 text-teal-500" /> What the worker can do</h2>
          <ul className="mt-4 space-y-3 text-xs leading-relaxed text-slate-600">
            <li className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gold-500" />Add properties with photos and send them for your approval.</li>
            <li className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gold-500" />See only their own records and your decisions.</li>
            <li className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gold-500" />Never see owner names or full phone numbers after saving.</li>
            <li className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gold-500" />Must set a new password at the first login.</li>
          </ul>
        </aside>
      </div>
    </>
  );
}