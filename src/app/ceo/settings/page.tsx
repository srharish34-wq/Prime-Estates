import type { Metadata } from 'next';
import Link from 'next/link';
import bcrypt from 'bcryptjs';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { AlertTriangle, CheckCircle2, MapPin, ShieldCheck, XCircle } from 'lucide-react';
import { audit } from '@/lib/audit';
import { CATEGORY_OPTIONS, SUBTYPES } from '@/lib/constants';
import { connectDB } from '@/lib/db';
import { requireCeo } from '@/lib/rbac';
import { PRIVATE_BUCKET, PUBLIC_BUCKET, getSupabase } from '@/lib/supabase';
import AuditLog from '@/models/AuditLog';
import City from '@/models/City';
import District from '@/models/District';
import Enquiry from '@/models/Enquiry';
import JvLead from '@/models/JvLead';
import Property from '@/models/Property';
import State from '@/models/State';
import User from '@/models/User';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Reports & Settings' };

const OBJECT_ID = /^[a-f\d]{24}$/i;
const DAY_MS = 86_400_000;
const RANGES = [
  { key: '7', label: 'Last 7 days' }, { key: '30', label: 'Last 30 days' }, { key: '90', label: 'Last 90 days' }, { key: 'all', label: 'All time' },
];

type Search = { [key: string]: string | string[] | undefined };
type Id = { toString(): string };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const text = (v: FormDataEntryValue | null, max: number) => String(v ?? '').trim().slice(0, max);
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const labelize = (v: string) => v.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const fmt = (d: Date | string) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

function go(params: Record<string, string>, hash: string): never {
  const u = new URL('/ceo/settings', 'http://local');
  Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
  redirect(u.pathname + u.search + hash);
}

/* ---------- server actions ---------- */
async function addCity(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const districtId = text(formData.get('district'), 40);
  const name = text(formData.get('name'), 80);
  if (!OBJECT_ID.test(districtId)) go({ e: 'L_DISTRICT' }, '#locations');
  if (name.length < 2 || !/^[\p{L}\p{N} .,'()-]+$/u.test(name)) go({ e: 'L_NAME' }, '#locations');

  await connectDB();
  const district = await District.findById(districtId).select('state').lean<{ state: Id } | null>();
  if (!district) go({ e: 'L_DISTRICT' }, '#locations');

  const exists = await City.findOne({ district: districtId, name: new RegExp(`^${escapeRegex(name)}$`, 'i') }).select('_id').lean();
  if (exists) go({ e: 'L_EXISTS' }, '#locations');

  const created = await City.create({ name, district: districtId, state: district.state });
  await audit({ actorId: ceo.id, action: 'CITY_ADDED', entityType: 'City', entityId: String(created._id), details: { name } });
  revalidatePath('/ceo/settings');
  go({ ok: 'CITY' }, '#locations');
}

async function changePassword(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const current = String(formData.get('current') ?? '');
  const next = String(formData.get('next') ?? '');
  const confirm = String(formData.get('confirm') ?? '');

  if (!current) go({ e: 'P_CURRENT' }, '#account');
  if (next.length < 8 || next.length > 72 || !/[A-Za-z]/.test(next) || !/\d/.test(next)) go({ e: 'P_RULES' }, '#account');
  if (next === current) go({ e: 'P_SAME' }, '#account');
  if (next !== confirm) go({ e: 'P_MATCH' }, '#account');

  await connectDB();
  const user = await User.findById(ceo.id).select('passwordHash').lean<{ passwordHash?: string } | null>();
  const ok = !!user?.passwordHash && (await bcrypt.compare(current, user.passwordHash));
  if (!ok) go({ e: 'P_CURRENT' }, '#account');

  await User.updateOne({ _id: ceo.id }, { $set: { passwordHash: await bcrypt.hash(next, 12), mustChangePassword: false } });
  await audit({ actorId: ceo.id, action: 'CEO_PASSWORD_CHANGED', entityType: 'User', entityId: ceo.id });
  go({ ok: 'PASSWORD' }, '#account');
}

/* ---------- page ---------- */
const OK: Record<string, string> = { CITY: 'City added. It will appear in the location lists.', PASSWORD: 'Your password was changed.' };
const ERR: Record<string, string> = {
  L_DISTRICT: 'Please choose a district.', L_NAME: 'Enter a valid city or locality name.', L_EXISTS: 'That city already exists in this district.',
  P_CURRENT: 'Your current password is not correct.', P_RULES: 'The new password needs 8 or more characters, with a letter and a number.',
  P_SAME: 'The new password must be different from the current one.', P_MATCH: 'The two new passwords do not match.',
};

async function bucketOk(name: string): Promise<boolean> {
  try {
    const { error } = await getSupabase().storage.from(name).list('', { limit: 1 });
    return !error;
  } catch {
    return false;
  }
}

function Check({ ok, label, help }: { ok: boolean; label: string; help?: string }) {
  return (
    <li className="flex items-start gap-3 py-3">
      {ok ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" /> : <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-coral-500" />}
      <div><p className="text-sm font-semibold text-navy-900">{label}</p>{!ok && help ? <p className="mt-0.5 text-xs text-coral-700">{help}</p> : null}</div>
    </li>
  );
}

export default async function SettingsPage({ searchParams }: { searchParams: Search }) {
  await requireCeo();
  await connectDB();

  const rangeRaw = one(searchParams.range);
  const range = RANGES.some((r) => r.key === rangeRaw) ? rangeRaw : '30';
  const since = range === 'all' ? null : new Date(Date.now() - Number(range) * DAY_MS);
  const submittedFilter = since ? { submittedAt: { $gte: since } } : {};
  const createdFilter = since ? { createdAt: { $gte: since } } : {};

  const [
    workerRows, listingRows, enquiryN, jvN, saleN, states, districts, districtCounts, cityCounts, logs,
    publicOk, privateOk,
  ] = await Promise.all([
    Property.aggregate<{ _id: { w: Id; s: string }; n: number }>([
      { $match: { source: { $ne: 'customer' }, submittedBy: { $ne: null }, status: { $ne: 'DRAFT' }, ...submittedFilter } },
      { $group: { _id: { w: '$submittedBy', s: '$status' }, n: { $sum: 1 } } },
    ]),
    Property.aggregate<{ _id: { c: string; sold: boolean }; n: number }>([
      { $match: { status: 'APPROVED' } },
      { $group: { _id: { c: '$category', sold: { $ifNull: ['$isSold', false] } }, n: { $sum: 1 } } },
    ]),
    Enquiry.countDocuments(createdFilter),
    JvLead.countDocuments(createdFilter),
    Property.countDocuments({ source: 'customer', status: { $ne: 'DRAFT' }, ...createdFilter }),
    State.find().sort({ name: 1 }).lean<{ _id: Id; name: string }[]>(),
    District.find().sort({ name: 1 }).select('name state').lean<{ _id: Id; name: string; state: Id }[]>(),
    District.aggregate<{ _id: Id; n: number }>([{ $group: { _id: '$state', n: { $sum: 1 } } }]),
    City.aggregate<{ _id: Id; n: number }>([{ $group: { _id: '$state', n: { $sum: 1 } } }]),
    AuditLog.find().sort({ createdAt: -1 }).limit(25).lean<{ _id: Id; actorId?: Id | null; action: string; entityType?: string; entityId?: string; createdAt: Date }[]>(),
    bucketOk(PUBLIC_BUCKET),
    bucketOk(PRIVATE_BUCKET),
  ]);

  /* worker report */
  const perWorker = new Map<string, Record<string, number>>();
  for (const r of workerRows) {
    const k = r._id.w.toString();
    const row = perWorker.get(k) ?? {};
    row[r._id.s] = (row[r._id.s] ?? 0) + r.n;
    perWorker.set(k, row);
  }
  const people = await User.find({ _id: { $in: [...perWorker.keys(), ...logs.map((l) => l.actorId?.toString()).filter((v): v is string => !!v)] } })
    .select('name workerId').lean<{ _id: Id; name: string; workerId?: string }[]>();
  const personById = new Map(people.map((p) => [p._id.toString(), p]));
  const workerReport = Array.from(perWorker.entries()).map(([id, s]) => {
    const approved = s.APPROVED ?? 0, rejected = s.REJECTED ?? 0, pending = s.PENDING ?? 0, fix = s.NEEDS_CORRECTION ?? 0;
    return {
      id, name: personById.get(id)?.name ?? 'Removed worker', workerId: personById.get(id)?.workerId ?? '',
      submitted: approved + rejected + pending + fix, approved, rejected, pending, fix,
      rate: approved + rejected > 0 ? `${Math.round((approved / (approved + rejected)) * 100)}%` : '-',
    };
  }).sort((a, b) => b.submitted - a.submitted);

  /* listing summary */
  const listingBy = new Map<string, { live: number; sold: number }>();
  for (const r of listingRows) {
    const row = listingBy.get(r._id.c) ?? { live: 0, sold: 0 };
    if (r._id.sold) row.sold += r.n; else row.live += r.n;
    listingBy.set(r._id.c, row);
  }

  /* locations */
  const dCount = new Map(districtCounts.map((r) => [r._id.toString(), r.n]));
  const cCount = new Map(cityCounts.map((r) => [r._id.toString(), r.n]));
  const districtsByState = new Map<string, typeof districts>();
  for (const d of districts) {
    const k = d.state.toString();
    districtsByState.set(k, [...(districtsByState.get(k) ?? []), d]);
  }

  /* system checks */
  const key = Buffer.from(process.env.OWNER_DATA_ENCRYPTION_KEY ?? '', 'base64');
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? '';
  const checks = [
    { ok: !!process.env.MONGODB_URI, label: 'Database connection (MongoDB)', help: 'Set MONGODB_URI.' },
    { ok: (process.env.NEXTAUTH_SECRET ?? '').length >= 32, label: 'Login security key', help: 'NEXTAUTH_SECRET should be at least 32 characters.' },
    { ok: key.length === 32, label: 'Owner data encryption key', help: 'OWNER_DATA_ENCRYPTION_KEY must be 32 random bytes in base64.' },
    { ok: publicOk, label: `Public image storage ("${PUBLIC_BUCKET}")`, help: 'Check the Supabase keys and that this bucket exists and is public.' },
    { ok: privateOk, label: `Private image storage ("${PRIVATE_BUCKET}")`, help: 'Check the Supabase keys and that this bucket exists and is private.' },
    { ok: !!process.env.RESEND_API_KEY, label: 'Email sending (optional)', help: 'Not set. Email alerts are off, in-app alerts still work.' },
    { ok: !!siteUrl && !siteUrl.includes('localhost'), label: 'Website address', help: 'NEXT_PUBLIC_SITE_URL still points to localhost. Set your real domain before launch.' },
  ];

  const okMsg = OK[one(searchParams.ok)];
  const errMsg = ERR[one(searchParams.e)];
  const rangeLabel = RANGES.find((r) => r.key === range)?.label ?? '';

  return (
    <>
      <div className="mb-8">
        <h1 className="font-display text-3xl">Reports &amp; settings</h1>
        <nav className="mt-3 flex flex-wrap gap-4 text-xs font-semibold text-navy-800">
          <a href="#reports" className="hover:underline">Reports</a><a href="#locations" className="hover:underline">Locations</a>
          <a href="#categories" className="hover:underline">Categories</a><a href="#account" className="hover:underline">My account</a>
          <a href="#system" className="hover:underline">System check</a><a href="#audit" className="hover:underline">Activity log</a>
        </nav>
      </div>

      {okMsg && <p className="mb-6 flex items-center gap-3 rounded-2xl border border-teal-500/30 bg-teal-500/5 px-5 py-3 text-sm text-teal-700" role="status"><CheckCircle2 className="h-5 w-5 shrink-0" /> {okMsg}</p>}
      {errMsg && <p className="mb-6 flex items-center gap-3 rounded-2xl border border-coral-500/40 bg-coral-500/10 px-5 py-3 text-sm text-coral-700" role="alert"><AlertTriangle className="h-5 w-5 shrink-0" /> {errMsg}</p>}

      {/* Reports */}
      <section id="reports" className="scroll-mt-6" aria-label="Reports">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl">Reports</h2>
          <nav aria-label="Report period" className="flex flex-wrap gap-2">
            {RANGES.map((r) => (
              <Link key={r.key} href={`/ceo/settings?range=${r.key}#reports`} aria-current={range === r.key ? 'page' : undefined}
                className={`rounded-full px-4 py-2 text-xs font-semibold transition ${range === r.key ? 'bg-navy-900 text-white shadow-card' : 'bg-white text-navy-800 hover:bg-navy-50'}`}>{r.label}</Link>
            ))}
          </nav>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[['Worker submissions', workerReport.reduce((s, w) => s + w.submitted, 0)], ['Customer sale requests', saleN], ['Enquiries', enquiryN], ['Joint venture leads', jvN]].map(([l, n]) => (
            <div key={String(l)} className="card p-5"><dd className="font-display text-3xl font-semibold text-navy-900">{n}</dd><dt className="mt-1 text-xs font-semibold text-slate-500">{l} ({rangeLabel.toLowerCase()})</dt></div>
          ))}
        </dl>

        <div className="card mt-6 overflow-hidden">
          <h3 className="px-5 pt-5 font-display text-lg">Worker submissions</h3>
          {workerReport.length === 0 ? <p className="px-5 py-10 text-center text-sm text-slate-600">No worker submissions in this period.</p> : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="bg-navy-900 text-xs uppercase tracking-wider text-white"><tr>{['Worker', 'Submitted', 'Approved', 'Rejected', 'Pending', 'Needs correction', 'Approval rate'].map((h) => <th key={h} scope="col" className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-navy-100">
                  {workerReport.map((w) => (
                    <tr key={w.id}><td className="px-4 py-3 font-semibold text-navy-900">{w.name}{w.workerId ? <span className="ml-1 font-normal text-slate-400">({w.workerId})</span> : null}</td>
                      <td className="px-4 py-3">{w.submitted}</td><td className="px-4 py-3 text-emerald-600">{w.approved}</td><td className="px-4 py-3 text-coral-600">{w.rejected}</td>
                      <td className="px-4 py-3">{w.pending}</td><td className="px-4 py-3">{w.fix}</td><td className="px-4 py-3 font-semibold">{w.rate}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card mt-6 overflow-hidden">
          <h3 className="px-5 pt-5 font-display text-lg">Approved listings by category</h3>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[420px] text-left text-sm">
              <thead className="bg-navy-900 text-xs uppercase tracking-wider text-white"><tr>{['Category', 'Available', 'Sold out', 'Total'].map((h) => <th key={h} scope="col" className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-navy-100">
                {CATEGORY_OPTIONS.map((c) => { const r = listingBy.get(c.value) ?? { live: 0, sold: 0 }; return (
                  <tr key={c.value}><td className="px-4 py-3 font-semibold text-navy-900">{c.label}</td><td className="px-4 py-3 text-emerald-600">{r.live}</td><td className="px-4 py-3 text-coral-600">{r.sold}</td><td className="px-4 py-3 font-semibold">{r.live + r.sold}</td></tr>
                ); })}
              </tbody>
            </table>
          </div>
          <p className="px-5 py-4 text-xs text-slate-500">Listing totals are all time. Use <Link href="/ceo/properties" className="font-semibold text-navy-800 underline-offset-4 hover:underline">All Properties</Link> to look at individual records.</p>
        </div>
      </section>

      {/* Locations */}
      <section id="locations" className="mt-12 scroll-mt-6" aria-label="Locations">
        <h2 className="flex items-center gap-2 font-display text-2xl"><MapPin className="h-5 w-5 text-gold-600" /> Locations</h2>
        <p className="mt-1 text-sm text-slate-600">One list is used by the website filters and by the worker and customer forms.</p>
        <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_380px]">
          <div className="card overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead className="bg-navy-900 text-xs uppercase tracking-wider text-white"><tr>{['State', 'Districts', 'Cities and localities'].map((h) => <th key={h} scope="col" className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-navy-100">
                {states.length === 0 ? <tr><td colSpan={3} className="px-4 py-8 text-center text-slate-600">No locations yet. Run <code>npm run seed:locations</code>.</td></tr> :
                  states.map((s) => (<tr key={s._id.toString()}><td className="px-4 py-3 font-semibold text-navy-900">{s.name}</td><td className="px-4 py-3">{dCount.get(s._id.toString()) ?? 0}</td><td className="px-4 py-3">{(cCount.get(s._id.toString()) ?? 0).toLocaleString('en-IN')}</td></tr>))}
              </tbody>
            </table>
          </div>
          <form action={addCity} className="card space-y-4 p-5">
            <h3 className="font-display text-lg">Add a city or locality</h3>
            <div>
              <label className="label" htmlFor="l-district">District</label>
              <select id="l-district" name="district" required defaultValue="" className="input">
                <option value="" disabled>Select a district</option>
                {states.map((s) => (<optgroup key={s._id.toString()} label={s.name}>{(districtsByState.get(s._id.toString()) ?? []).map((d) => <option key={d._id.toString()} value={d._id.toString()}>{d.name}</option>)}</optgroup>))}
              </select>
            </div>
            <div><label className="label" htmlFor="l-name">City or locality name</label><input id="l-name" name="name" required minLength={2} maxLength={80} className="input" /></div>
            <button type="submit" className="btn-primary btn-sm">Add</button>
          </form>
        </div>
      </section>

      {/* Categories */}
      <section id="categories" className="mt-12 scroll-mt-6" aria-label="Categories">
        <h2 className="font-display text-2xl">Categories</h2>
        <p className="mt-1 text-sm text-slate-600">These are fixed in the code so every form and filter stays consistent. Ask your developer to change them.</p>
        <div className="mt-5 grid gap-4 md:grid-cols-3">
          {CATEGORY_OPTIONS.map((c) => (
            <div key={c.value} className="card p-5"><h3 className="font-display text-lg">{c.label}</h3>
              <ul className="mt-3 space-y-1 text-sm text-slate-600">{SUBTYPES[c.value].map((s) => <li key={s.value}>{s.label}</li>)}</ul></div>
          ))}
        </div>
      </section>

      {/* Account */}
      <section id="account" className="mt-12 scroll-mt-6" aria-label="My account">
        <h2 className="font-display text-2xl">My account</h2>
        <form action={changePassword} className="card mt-5 max-w-xl space-y-4 p-6">
          <h3 className="font-display text-lg">Change my password</h3>
          <div><label className="label" htmlFor="p-cur">Current password</label><input id="p-cur" name="current" type="password" autoComplete="current-password" required className="input" /></div>
          <div><label className="label" htmlFor="p-new">New password</label><input id="p-new" name="next" type="password" autoComplete="new-password" required minLength={8} maxLength={72} className="input" /><p className="mt-1 text-xs text-slate-500">At least 8 characters, with a letter and a number.</p></div>
          <div><label className="label" htmlFor="p-conf">Confirm new password</label><input id="p-conf" name="confirm" type="password" autoComplete="new-password" required className="input" /></div>
          <button type="submit" className="btn-primary btn-sm"><ShieldCheck className="h-4 w-4" /> Change password</button>
        </form>
      </section>

      {/* System */}
      <section id="system" className="mt-12 scroll-mt-6" aria-label="System check">
        <h2 className="font-display text-2xl">System check</h2>
        <ul className="card mt-5 divide-y divide-navy-100 px-5">{checks.map((c) => <Check key={c.label} {...c} />)}</ul>
      </section>

      {/* Audit */}
      <section id="audit" className="mt-12 scroll-mt-6" aria-label="Activity log">
        <h2 className="font-display text-2xl">Recent activity log</h2>
        <div className="card mt-5 overflow-hidden">
          {logs.length === 0 ? <p className="px-5 py-10 text-center text-sm text-slate-600">No activity recorded yet.</p> : (
            <ul className="divide-y divide-navy-100">
              {logs.map((l) => (
                <li key={l._id.toString()} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
                  <span><strong className="text-navy-900">{l.actorId ? personById.get(l.actorId.toString())?.name ?? 'Someone' : 'System'}</strong> <span className="text-slate-600">{labelize(l.action).toLowerCase()}</span>{l.entityId ? <span className="ml-1 font-mono text-xs text-slate-500">{l.entityId}</span> : null}</span>
                  <span className="text-xs text-slate-400">{fmt(l.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}