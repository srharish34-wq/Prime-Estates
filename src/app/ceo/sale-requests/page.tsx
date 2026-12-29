import type { Metadata } from 'next';
import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, HandCoins, PhoneCall, Search } from 'lucide-react';
import { audit } from '@/lib/audit';
import { connectDB } from '@/lib/db';
import { requireCeo } from '@/lib/rbac';
import { signedUrlsFor } from '@/lib/supabase';
import OwnerContact from '@/models/OwnerContact';
import Property from '@/models/Property';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Sale Requests' };

const PAGE_SIZE = 20;
const PROPERTY_ID = /^PE-\d{4}-\d{5}$/;
const TABS = [
  { key: 'PENDING', label: 'Pending' },
  { key: 'NEEDS_CORRECTION', label: 'Needs correction' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'ALL', label: 'All' },
];
const STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'Pending review', cls: 'bg-gold-300 text-navy-950' },
  NEEDS_CORRECTION: { label: 'Needs correction', cls: 'bg-violet-500 text-white' },
  REJECTED: { label: 'Rejected', cls: 'bg-coral-500 text-white' },
  APPROVED: { label: 'Approved', cls: 'bg-emerald-500 text-white' },
};

type Search = { [key: string]: string | string[] | undefined };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const labelize = (v: string) => v.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const fmt = (d: Date | string) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
function formatPrice(price?: number | null, onRequest?: boolean): string {
  if (onRequest || !price || price <= 0) return 'Price on request';
  const t = (n: number) => String(Math.round(n * 100) / 100);
  if (price >= 1e7) return `Rs. ${t(price / 1e7)} Cr`;
  if (price >= 1e5) return `Rs. ${t(price / 1e5)} Lakh`;
  return `Rs. ${price.toLocaleString('en-IN')}`;
}

function safeBack(raw: FormDataEntryValue | null): string {
  const v = String(raw ?? '');
  return v.startsWith('/ceo/sale-requests') && !v.includes('\\') ? v.slice(0, 400) : '/ceo/sale-requests';
}
function go(path: string, params: Record<string, string>): never {
  const u = new URL(path, 'http://local');
  ['ok', 'e'].forEach((k) => u.searchParams.delete(k));
  Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
  redirect(u.pathname + u.search);
}

async function contactedAction(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const back = safeBack(formData.get('back'));
  const id = String(formData.get('id') ?? '').trim().toUpperCase();
  const mark = formData.get('to') === 'mark';
  if (!PROPERTY_ID.test(id)) go(back, { e: 'INVALID' });

  await connectDB();
  const done = await Property.findOneAndUpdate(
    { propertyId: id, source: 'customer' },
    mark ? { $set: { ceoContactedAt: new Date(), ceoContactedBy: ceo.id } } : { $unset: { ceoContactedAt: 1, ceoContactedBy: 1 } },
  ).select('_id').lean();
  if (!done) go(back, { e: 'NOT_FOUND' });

  await audit({ actorId: ceo.id, action: mark ? 'SALE_REQUEST_CONTACTED' : 'SALE_REQUEST_UNCONTACTED', entityType: 'Property', entityId: id });
  revalidatePath('/ceo/sale-requests');
  go(back, { ok: mark ? 'MARKED' : 'UNMARKED' });
}

type Id = { toString(): string };
interface Row {
  _id: Id;
  propertyId: string;
  title: string;
  category: string;
  city?: string;
  district?: string;
  state?: string;
  status: string;
  price?: number | null;
  priceOnRequest?: boolean;
  ownerPhoneMasked?: string;
  ceoContactedAt?: Date | null;
  submittedAt?: Date | null;
  createdAt: Date;
  images?: { path?: string; isCover?: boolean }[];
}

export default async function SaleRequestsPage({ searchParams }: { searchParams: Search }) {
  await requireCeo();
  await connectDB();

  const tabRaw = one(searchParams.status).toUpperCase();
  const tab = TABS.some((t) => t.key === tabRaw) ? tabRaw : 'PENDING';
  const q = one(searchParams.q).trim().slice(0, 60);
  const page = Math.max(1, Math.min(500, parseInt(one(searchParams.page), 10) || 1));

  const filter: Record<string, unknown> = { source: 'customer', status: tab === 'ALL' ? { $ne: 'DRAFT' } : tab };
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ propertyId: rx }, { title: rx }, { city: rx }, { district: rx }];
  }

  const [rows, total, countRows] = await Promise.all([
    Property.find(filter)
      .select('propertyId title category city district state status price priceOnRequest ownerPhoneMasked ceoContactedAt submittedAt createdAt images')
      .sort(tab === 'PENDING' ? { createdAt: 1 } : { updatedAt: -1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .lean<Row[]>(),
    Property.countDocuments(filter),
    Property.aggregate<{ _id: string; n: number }>([
      { $match: { source: 'customer', status: { $ne: 'DRAFT' } } },
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]),
  ]);

  const counts: Record<string, number> = Object.fromEntries(countRows.map((r) => [r._id, r.n]));
  const countFor = (k: string) => (k === 'ALL' ? Object.values(counts).reduce((a, b) => a + b, 0) : counts[k] ?? 0);

  const coverPath = (r: Row) => r.images?.find((i) => i.isCover && i.path)?.path ?? r.images?.find((i) => i.path)?.path;
  const [urls, owners] = await Promise.all([
    signedUrlsFor(rows.map(coverPath).filter((p): p is string => !!p)),
    rows.length ? OwnerContact.find({ property: { $in: rows.map((r) => r._id) } }).select('property ownerName').lean<{ property: Id; ownerName?: string }[]>() : Promise.resolve([]),
  ]);
  const ownerName = new Map(owners.map((o) => [o.property.toString(), o.ownerName ?? '']));

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (extra: { status?: string; page?: number } = {}) => {
    const p = new URLSearchParams();
    const s = extra.status ?? tab;
    if (s !== 'PENDING') p.set('status', s);
    if (q) p.set('q', q);
    if (extra.page && extra.page > 1) p.set('page', String(extra.page));
    const qs = p.toString();
    return qs ? `/ceo/sale-requests?${qs}` : '/ceo/sale-requests';
  };
  const backHref = href({ page });

  const okMsg = one(searchParams.ok) === 'MARKED' ? 'Marked as contacted.' : one(searchParams.ok) === 'UNMARKED' ? 'Contact mark removed.' : '';
  const errMsg = one(searchParams.e) ? 'That request could not be completed.' : '';

  return (
    <>
      <div className="mb-8">
        <h1 className="font-display text-3xl">Sale requests</h1>
        <p className="mt-1 text-sm text-slate-600">Properties that customers sent through the Sell page. Call the customer, check the details, then approve or reject.</p>
      </div>

      {okMsg && <p className="mb-6 flex items-center gap-3 rounded-2xl border border-teal-500/30 bg-teal-500/5 px-5 py-3 text-sm text-teal-700" role="status"><CheckCircle2 className="h-5 w-5 shrink-0" /> {okMsg}</p>}
      {errMsg && <p className="mb-6 flex items-center gap-3 rounded-2xl border border-coral-500/40 bg-coral-500/10 px-5 py-3 text-sm text-coral-700" role="alert"><AlertTriangle className="h-5 w-5 shrink-0" /> {errMsg}</p>}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
          {TABS.map((t) => (
            <Link key={t.key} href={href({ status: t.key })} aria-current={tab === t.key ? 'page' : undefined}
              className={`rounded-full px-4 py-2 text-xs font-semibold transition ${tab === t.key ? 'bg-navy-900 text-white shadow-card' : 'bg-white text-navy-800 hover:bg-navy-50'}`}>
              {t.label} <span className="ml-1 opacity-70">{countFor(t.key)}</span>
            </Link>
          ))}
        </nav>
        <form method="get" action="/ceo/sale-requests" className="flex gap-2" role="search">
          {tab !== 'PENDING' && <input type="hidden" name="status" value={tab} />}
          <input name="q" defaultValue={q} placeholder="Search ID, title or place" className="input w-60" aria-label="Search sale requests" />
          <button type="submit" className="btn-primary btn-sm" aria-label="Search"><Search className="h-4 w-4" /></button>
        </form>
      </div>

      {rows.length === 0 ? (
        <div className="card mt-6 px-6 py-16 text-center">
          <HandCoins className="mx-auto h-10 w-10 text-navy-300" />
          <h2 className="mt-4 font-display text-xl">{tab === 'PENDING' && !q ? 'No sale requests are waiting' : 'No records found'}</h2>
          <p className="mt-2 text-sm text-slate-600">New customer requests will appear here.</p>
        </div>
      ) : (
        <ul className="mt-6 space-y-4">
          {rows.map((r) => {
            const cover = coverPath(r);
            const thumb = cover ? urls[cover] : '';
            const st = STATUS_STYLE[r.status] ?? STATUS_STYLE.PENDING;
            const name = ownerName.get(r._id.toString());
            return (
              <li key={r.propertyId} className="card flex flex-col gap-4 p-4 sm:flex-row">
                <div className="h-36 w-full shrink-0 overflow-hidden rounded-xl bg-mist sm:h-32 sm:w-44">
                  {thumb ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={thumb} alt="" className="h-full w-full object-cover" loading="lazy" />
                  ) : <div className="flex h-full items-center justify-center text-xs text-slate-400">No photo</div>}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-500">{r.propertyId}</span>
                    <span className={`badge ${st.cls}`}>{st.label}</span>
                    {r.ceoContactedAt ? <span className="badge bg-teal-500 text-white"><PhoneCall className="mr-1 h-3 w-3" /> Contacted {fmt(r.ceoContactedAt)}</span> : r.status === 'PENDING' ? <span className="badge bg-slate-200 text-slate-700">Not contacted yet</span> : null}
                  </div>
                  <h2 className="mt-1 truncate font-display text-lg">{r.title}</h2>
                  <p className="mt-1 text-xs text-slate-500">{labelize(r.category)} | {[r.city, r.district, r.state].filter(Boolean).join(', ')} | {formatPrice(r.price, r.priceOnRequest)}</p>
                  <p className="mt-1 text-xs text-slate-600">Customer: <strong className="text-navy-900">{name || 'Not available'}</strong> | Phone: <span className="font-mono">{r.ownerPhoneMasked || '-'}</span> | Sent {fmt(r.submittedAt ?? r.createdAt)}</p>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <Link href={`/ceo/approvals/${r.propertyId}`} prefetch={false} className={r.status === 'PENDING' ? 'btn-gold btn-sm' : 'btn-outline btn-sm'}>
                      {r.status === 'PENDING' ? 'Review and call' : 'Open'}
                    </Link>
                    <form action={contactedAction}>
                      <input type="hidden" name="id" value={r.propertyId} />
                      <input type="hidden" name="to" value={r.ceoContactedAt ? 'unmark' : 'mark'} />
                      <input type="hidden" name="back" value={backHref} />
                      <button type="submit" className="btn-outline btn-sm"><PhoneCall className="h-4 w-4" /> {r.ceoContactedAt ? 'Remove contacted mark' : 'Mark as contacted'}</button>
                    </form>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {totalPages > 1 && (
        <nav aria-label="Pagination" className="mt-8 flex items-center justify-center gap-3">
          {page > 1 && <Link href={href({ page: page - 1 })} className="btn-outline btn-sm" rel="prev"><ChevronLeft className="h-4 w-4" /> Previous</Link>}
          <span className="text-xs font-semibold text-slate-600">Page {page} of {totalPages}</span>
          {page < totalPages && <Link href={href({ page: page + 1 })} className="btn-outline btn-sm" rel="next">Next <ChevronRight className="h-4 w-4" /></Link>}
        </nav>
      )}
      <p className="mt-6 text-xs text-slate-500">The customer&apos;s full phone number is shown on the review page, and each view is saved in the audit log.</p>
    </>
  );
}