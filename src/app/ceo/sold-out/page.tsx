import type { Metadata } from 'next';
import Link from 'next/link';
import { createHmac } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { AlertTriangle, Ban, CheckCircle2, ExternalLink, RotateCcw, Search } from 'lucide-react';
import SoldOutSeal from '@/components/property/SoldOutSeal';
import { audit } from '@/lib/audit';
import SoldOutSearch from '@/components/ceo/SoldOutSearch';
import { connectDB } from '@/lib/db';
import { notifyUser } from '@/lib/notify';
import { requireCeo } from '@/lib/rbac';
import OwnerContact from '@/models/OwnerContact';
import Property from '@/models/Property';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Mark Sold Out' };

const PROPERTY_ID = /^PE-\d{4}-\d{5}$/;
const IST_MS = 5.5 * 60 * 60 * 1000;

type Search = { [key: string]: string | string[] | undefined };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const text = (v: FormDataEntryValue | null, max: number) => String(v ?? '').trim().slice(0, max);
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const labelize = (v: string) => v.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const fmtDate = (d: Date | string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const todayIST = () => new Date(Date.now() + IST_MS).toISOString().slice(0, 10);

function formatPrice(price?: number | null, onRequest?: boolean): string {
  if (onRequest || !price || price <= 0) return 'Price on request';
  const t = (n: number) => String(Math.round(n * 100) / 100);
  if (price >= 1e7) return `Rs. ${t(price / 1e7)} Cr`;
  if (price >= 1e5) return `Rs. ${t(price / 1e5)} Lakh`;
  return `Rs. ${price.toLocaleString('en-IN')}`;
}

/** Same method the server uses when it saves an owner phone, so an exact phone search can find it. */
function phoneHash(phone10: string): string {
  const key = Buffer.from(process.env.OWNER_DATA_ENCRYPTION_KEY ?? '', 'base64');
  if (key.length !== 32) throw new Error('OWNER_DATA_ENCRYPTION_KEY must be 32 bytes (base64).');
  return createHmac('sha256', key).update(`phone:${phone10}`).digest('hex');
}

function go(q: string, params: Record<string, string>): never {
  const u = new URL('/ceo/sold-out', 'http://local');
  if (q) u.searchParams.set('q', q.slice(0, 60));
  Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
  redirect(u.pathname + u.search);
}

function revalidateAll(id: string) {
  revalidatePath('/');
  revalidatePath('/buy');
  revalidatePath(`/property/${id}`);
  revalidatePath('/ceo');
  revalidatePath('/ceo/sold-out');
  revalidatePath('/ceo/properties');
}

/* ---------- server actions ---------- */
async function markSold(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const id = text(formData.get('id'), 20).toUpperCase();
  const q = text(formData.get('q'), 60);
  const note = text(formData.get('note'), 200);
  const soldOn = text(formData.get('soldOn'), 10);
  if (!PROPERTY_ID.test(id)) go(q, { e: 'INVALID' });

  let soldAt = new Date();
  if (soldOn) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(soldOn) || soldOn > todayIST() || soldOn < '2000-01-01') go(q, { e: 'DATE' });
    soldAt = new Date(`${soldOn}T12:00:00+05:30`);
  }

  await connectDB();
  // Atomic: only an approved property that is not already sold can be marked. A second click does nothing.
  const done = await Property.findOneAndUpdate(
    { propertyId: id, status: 'APPROVED', isSold: { $ne: true } },
    { $set: { isSold: true, soldAt, soldBy: ceo.id, soldNote: note } },
  ).select('title submittedBy').lean<{ title: string; submittedBy?: { toString(): string } | null } | null>();
  if (!done) go(q, { e: 'NOT_AVAILABLE' });

  await audit({ actorId: ceo.id, action: 'PROPERTY_SOLD', entityType: 'Property', entityId: id, details: note ? { note } : undefined });
  if (done.submittedBy) {
    try {
      await notifyUser({ userId: done.submittedBy.toString(), type: 'SOLD', title: 'Property sold', message: `${done.title} (${id}) has been marked as sold out.`, link: `/worker/my-uploads/${id}` });
    } catch (err) {
      console.error('[sold-out] could not notify the worker:', err);
    }
  }
  revalidateAll(id);
  go(q, { ok: 'SOLD', id });
}

async function markAvailable(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const id = text(formData.get('id'), 20).toUpperCase();
  const q = text(formData.get('q'), 60);
  if (!PROPERTY_ID.test(id)) go(q, { e: 'INVALID' });

  await connectDB();
  const done = await Property.findOneAndUpdate(
    { propertyId: id, isSold: true },
    { $set: { isSold: false, soldAt: null, soldNote: '' } },
  ).select('title submittedBy').lean<{ title: string; submittedBy?: { toString(): string } | null } | null>();
  if (!done) go(q, { e: 'NOT_SOLD' });

  await audit({ actorId: ceo.id, action: 'PROPERTY_AVAILABLE', entityType: 'Property', entityId: id });
  if (done.submittedBy) {
    try {
      await notifyUser({ userId: done.submittedBy.toString(), type: 'GENERAL', title: 'Property available again', message: `${done.title} (${id}) is available again.`, link: `/worker/my-uploads/${id}` });
    } catch (err) {
      console.error('[sold-out] could not notify the worker:', err);
    }
  }
  revalidateAll(id);
  go(q, { ok: 'AVAILABLE', id });
}

/* ---------- page ---------- */
const OK: Record<string, string> = {
  SOLD: 'was marked as SOLD OUT. The red seal now shows on the website and in the worker portal.',
  AVAILABLE: 'is available again. The seal was removed.',
};
const ERR: Record<string, string> = {
  INVALID: 'That request was not valid.',
  DATE: 'Please choose a sold date that is today or earlier.',
  NOT_AVAILABLE: 'This property could not be marked. It must be approved and not already sold.',
  NOT_SOLD: 'This property was not marked as sold.',
};

interface Row {
  propertyId: string;
  title: string;
  category: string;
  city?: string;
  district?: string;
  status: string;
  price?: number | null;
  priceOnRequest?: boolean;
  isSold?: boolean;
  soldAt?: Date | null;
  soldNote?: string;
  images?: { publicUrl?: string; isCover?: boolean }[];
}

const SELECT = 'propertyId title category city district status price priceOnRequest isSold soldAt soldNote images';

function Card({ p, q, today }: { p: Row; q: string; today: string }) {
  const img = p.images?.find((i) => i.isCover && i.publicUrl) ?? p.images?.find((i) => i.publicUrl);
  const sold = !!p.isSold;
  return (
    <li className="card flex flex-col gap-5 p-4 sm:flex-row">
      <div className="relative h-40 w-full shrink-0 overflow-hidden rounded-xl bg-mist sm:h-36 sm:w-52">
        {img?.publicUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={img.publicUrl} alt="" className={`h-full w-full object-cover ${sold ? 'opacity-70' : ''}`} />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-slate-400">No public photo</div>
        )}
        {sold && <SoldOutSeal size="md" />}
      </div>

      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-slate-500">{p.propertyId}</p>
        <h3 className="mt-0.5 truncate font-display text-lg">{p.title}</h3>
        <p className="mt-1 text-xs text-slate-500">{labelize(p.category)} | {[p.city, p.district].filter(Boolean).join(', ')} | {formatPrice(p.price, p.priceOnRequest)}</p>
        {sold && <p className="mt-2 text-xs text-coral-700">Sold{p.soldAt ? ` on ${fmtDate(p.soldAt)}` : ''}{p.soldNote ? `. Note: ${p.soldNote}` : ''}</p>}

        <div className="mt-4 flex flex-wrap items-start gap-3">
          {p.status !== 'APPROVED' ? (
            <p className="text-xs text-slate-500">Only approved properties can be marked as sold out (status: {labelize(p.status)}).</p>
          ) : sold ? (
            <details className="w-full max-w-md rounded-xl border border-navy-100 p-3">
              <summary className="cursor-pointer text-sm font-semibold text-navy-800">Mark available again</summary>
              <p className="mt-2 text-xs text-slate-600">The red seal is removed and customers can enquire again.</p>
              <form action={markAvailable} className="mt-3">
                <input type="hidden" name="id" value={p.propertyId} /><input type="hidden" name="q" value={q} />
                <button type="submit" className="btn-primary btn-sm"><RotateCcw className="h-4 w-4" /> Yes, mark available</button>
              </form>
            </details>
          ) : (
            <details className="w-full max-w-md rounded-xl border border-coral-500/30 p-3">
              <summary className="cursor-pointer text-sm font-semibold text-coral-700">Mark as SOLD OUT</summary>
              <form action={markSold} className="mt-3 space-y-3">
                <input type="hidden" name="id" value={p.propertyId} /><input type="hidden" name="q" value={q} />
                <div className="grid gap-3 sm:grid-cols-[150px_1fr]">
                  <div>
                    <label className="label" htmlFor={`d-${p.propertyId}`}>Sold on</label>
                    <input id={`d-${p.propertyId}`} type="date" name="soldOn" defaultValue={today} max={today} min="2000-01-01" required className="input" />
                  </div>
                  <div>
                    <label className="label" htmlFor={`n-${p.propertyId}`}>Note (optional)</label>
                    <input id={`n-${p.propertyId}`} name="note" maxLength={200} placeholder="For example: sold to a private buyer" className="input" />
                  </div>
                </div>
                <button type="submit" className="btn-danger btn-sm"><Ban className="h-4 w-4" /> Yes, mark as sold out</button>
              </form>
            </details>
          )}
          {p.status === 'APPROVED' && (
            <a href={`/property/${p.propertyId}`} target="_blank" rel="noopener noreferrer" className="btn-outline btn-sm"><ExternalLink className="h-4 w-4" /> View on website</a>
          )}
        </div>
      </div>
    </li>
  );
}

export default async function SoldOutPage({ searchParams }: { searchParams: Search }) {
  const ceo = await requireCeo();
  await connectDB();

  const q = one(searchParams.q).trim().slice(0, 60);
  const today = todayIST();

  /* search */
  let results: Row[] | null = null;
  let searchKind: 'id' | 'phone' | 'text' | '' = '';
  if (q) {
    const digits = q.replace(/\D/g, '');
    const looksLikePhone = /^[\d\s+\-()]+$/.test(q) && digits.length >= 10 && digits.length <= 12;
    if (PROPERTY_ID.test(q.toUpperCase())) {
      searchKind = 'id';
      results = await Property.find({ propertyId: q.toUpperCase(), status: { $ne: 'DRAFT' } }).select(SELECT).limit(1).lean<Row[]>();
    } else if (looksLikePhone && /^[6-9]\d{9}$/.test(digits.slice(-10))) {
      searchKind = 'phone';
      const phone10 = digits.slice(-10);
      // Looking up an owner by phone is sensitive, so it is written to the audit log first.
      await audit({ actorId: ceo.id, action: 'OWNER_PHONE_SEARCH', entityType: 'Search', entityId: `******${phone10.slice(-4)}` });
      const owners = await OwnerContact.find({ ownerPhoneHash: phoneHash(phone10) }).select('property').limit(20).lean<{ property: { toString(): string } }[]>();
      results = owners.length
        ? await Property.find({ _id: { $in: owners.map((o) => o.property) }, status: { $ne: 'DRAFT' } }).select(SELECT).limit(20).lean<Row[]>()
        : [];
    } else {
      searchKind = 'text';
      const rx = new RegExp(escapeRegex(q), 'i');
      results = await Property.find({ status: { $ne: 'DRAFT' }, $or: [{ title: rx }, { city: rx }, { district: rx }, { propertyId: rx }] })
        .select(SELECT).sort({ updatedAt: -1 }).limit(12).lean<Row[]>();
    }
  }

  const [recent, soldCount, availableCount] = await Promise.all([
    Property.find({ isSold: true }).select(SELECT).sort({ soldAt: -1 }).limit(15).lean<Row[]>(),
    Property.countDocuments({ status: 'APPROVED', isSold: true }),
    Property.countDocuments({ status: 'APPROVED', isActive: true, isSold: { $ne: true } }),
  ]);

  const okKey = one(searchParams.ok);
  const okId = one(searchParams.id).toUpperCase();
  const okMsg = OK[okKey] && PROPERTY_ID.test(okId) ? `${okId} ${OK[okKey]}` : '';
  const errMsg = ERR[one(searchParams.e)] ?? '';

  return (
    <>
      <div className="mb-8">
        <h1 className="font-display text-3xl">Mark sold out</h1>
        <p className="mt-1 text-sm text-slate-600">Find a property and mark it as sold. A red SOLD OUT seal then appears on the website and in the worker portal straight away.</p>
      </div>

      {okMsg && <p className="mb-6 flex items-center gap-3 rounded-2xl border border-teal-500/30 bg-teal-500/5 px-5 py-3 text-sm text-teal-700" role="status"><CheckCircle2 className="h-5 w-5 shrink-0" /> {okMsg}</p>}
      {errMsg && <p className="mb-6 flex items-center gap-3 rounded-2xl border border-coral-500/40 bg-coral-500/10 px-5 py-3 text-sm text-coral-700" role="alert"><AlertTriangle className="h-5 w-5 shrink-0" /> {errMsg}</p>}

      <dl className="mb-6 grid grid-cols-2 gap-4 sm:max-w-md">
        <div className="card p-5"><dd className="font-display text-3xl font-semibold text-emerald-600">{availableCount}</dd><dt className="text-xs font-semibold text-slate-500">Available listings</dt></div>
        <div className="card p-5"><dd className="font-display text-3xl font-semibold text-coral-600">{soldCount}</dd><dt className="text-xs font-semibold text-slate-500">Sold out</dt></div>
      </dl>
      <SoldOutSearch />

      <form method="get" action="/ceo/sold-out" className="card p-5" role="search">
        <label className="label" htmlFor="q">Find a property</label>
        <div className="flex flex-wrap gap-3">
          <input id="q" name="q" defaultValue={q} placeholder="Property ID, title, place or the owner's 10-digit phone" className="input min-w-[260px] flex-1" autoFocus />
          <button type="submit" className="btn-primary"><Search className="h-4 w-4" /> Search</button>
        </div>
        <p className="mt-2 text-xs text-slate-500">Searching by owner phone is recorded in the audit log.</p>
      </form>

      {results && (
        <section className="mt-8" aria-label="Search results">
          <h2 className="font-display text-xl">{results.length} {results.length === 1 ? 'result' : 'results'}{searchKind === 'phone' ? ' for that owner phone' : ''}</h2>
          {results.length > 0 ? (
            <ul className="mt-4 space-y-4">{results.map((p) => <Card key={p.propertyId} p={p} q={q} today={today} />)}</ul>
          ) : (
            <div className="card mt-4 px-6 py-12 text-center text-sm text-slate-600">
              Nothing matched. Check the Property ID (for example PE-2026-00124) or try the title or place.
            </div>
          )}
        </section>
      )}

      <section className="mt-10" aria-label="Recently sold">
        <h2 className="font-display text-xl">Recently sold</h2>
        {recent.length > 0 ? (
          <ul className="mt-4 space-y-4">{recent.map((p) => <Card key={p.propertyId} p={p} q={q} today={today} />)}</ul>
        ) : (
          <p className="card mt-4 px-6 py-12 text-center text-sm text-slate-600">No property has been marked as sold out yet.</p>
        )}
        <p className="mt-6 text-xs text-slate-500">Need to see the whole record? Open it from <Link href="/ceo/properties" className="font-semibold text-navy-800 underline-offset-4 hover:underline">All Properties</Link>.</p>
      </section>
    </>
  );
}