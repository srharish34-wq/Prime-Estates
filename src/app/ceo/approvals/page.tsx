import type { Metadata } from 'next';
import Link from 'next/link';
import { CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck, Search, XCircle } from 'lucide-react';
import { connectDB } from '@/lib/db';
import { requireCeo } from '@/lib/rbac';
import { signedUrlsFor } from '@/lib/supabase';
import Property from '@/models/Property';
import User from '@/models/User';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Property Approvals' };

type Search = { [key: string]: string | string[] | undefined };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

const PAGE_SIZE = 20;
const PROPERTY_ID = /^PE-\d{4}-\d{5}$/;
const TABS = [
  { key: 'PENDING', label: 'Pending' },
  { key: 'NEEDS_CORRECTION', label: 'Needs correction' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'ALL', label: 'All' },
] as const;

const STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'Pending review', cls: 'bg-gold-300 text-navy-950' },
  NEEDS_CORRECTION: { label: 'Needs correction', cls: 'bg-violet-500 text-white' },
  REJECTED: { label: 'Rejected', cls: 'bg-coral-500 text-white' },
  APPROVED: { label: 'Approved', cls: 'bg-emerald-500 text-white' },
};

const DONE: Record<string, string> = {
  approved: 'approved and is now live on the website.',
  rejected: 'rejected. The worker has been told the reason.',
  changes: 'sent back to the worker for correction.',
};
const ERRORS: Record<string, string> = {
  NOT_FOUND: 'That property could not be found.',
};

const labelize = (v: string) => v.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const fmtDate = (d: Date | string) =>
  new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

type Id = { toString(): string };
interface Row {
  propertyId: string;
  title: string;
  category: string;
  subtype?: string;
  city?: string;
  district?: string;
  status: string;
  isSold?: boolean;
  images?: { path?: string; isCover?: boolean }[];
  submittedBy?: Id | null;
  submittedAt?: Date | null;
}

export default async function ApprovalsPage({ searchParams }: { searchParams: Search }) {
  await requireCeo();
  await connectDB();

  const rawTab = one(searchParams.status).toUpperCase();
  const tab = TABS.some((t) => t.key === rawTab) ? rawTab : 'PENDING';
  const q = one(searchParams.q).trim().slice(0, 60);
  const page = Math.max(1, Math.min(500, parseInt(one(searchParams.page), 10) || 1));

  // Customer sale requests have their own page. This list is for worker submissions.
  const filter: Record<string, unknown> = {
    source: { $ne: 'customer' },
    status: tab === 'ALL' ? { $ne: 'DRAFT' } : tab,
  };
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ propertyId: rx }, { title: rx }, { city: rx }, { district: rx }];
  }

  const [rows, total, countRows] = await Promise.all([
    Property.find(filter)
      .select('propertyId title category subtype city district status isSold images submittedBy submittedAt')
      .sort(tab === 'PENDING' ? { submittedAt: 1 } : { updatedAt: -1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .lean<Row[]>(),
    Property.countDocuments(filter),
    Property.aggregate<{ _id: string; n: number }>([
      { $match: { source: { $ne: 'customer' }, status: { $ne: 'DRAFT' } } },
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]),
  ]);

  const counts: Record<string, number> = Object.fromEntries(countRows.map((r) => [r._id, r.n]));
  const countFor = (key: string) =>
    key === 'ALL'
      ? (counts.PENDING ?? 0) + (counts.NEEDS_CORRECTION ?? 0) + (counts.APPROVED ?? 0) + (counts.REJECTED ?? 0)
      : counts[key] ?? 0;

  const coverOf = (r: Row) => r.images?.find((i) => i.isCover && i.path)?.path ?? r.images?.find((i) => i.path)?.path;
  const submitterIds = Array.from(new Set(rows.map((r) => r.submittedBy?.toString()).filter((v): v is string => !!v)));
  const [urls, submitters] = await Promise.all([
    signedUrlsFor(rows.map(coverOf).filter((p): p is string => !!p)),
    submitterIds.length
      ? User.find({ _id: { $in: submitterIds } }).select('name workerId').lean<{ _id: Id; name: string; workerId?: string }[]>()
      : Promise.resolve([]),
  ]);
  const nameOf = new Map(submitters.map((u) => [u._id.toString(), u]));

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (opts: { status?: string; page?: number }) => {
    const p = new URLSearchParams();
    const s = opts.status ?? tab;
    if (s !== 'PENDING') p.set('status', s);
    if (q) p.set('q', q);
    if (opts.page && opts.page > 1) p.set('page', String(opts.page));
    const qs = p.toString();
    return qs ? `/ceo/approvals?${qs}` : '/ceo/approvals';
  };

  const doneKey = one(searchParams.ok);
  const doneId = one(searchParams.id).toUpperCase();
  const banner = DONE[doneKey] && PROPERTY_ID.test(doneId) ? `${doneId} ${DONE[doneKey]}` : '';
  const errorBanner = ERRORS[one(searchParams.e)] ?? '';

  return (
    <>
      <div className="mb-8">
        <h1 className="font-display text-3xl">Property approvals</h1>
        <p className="mt-1 text-sm text-slate-600">
          Properties submitted by your workers. Customer sale requests are on the{' '}
          <Link href="/ceo/sale-requests" className="font-semibold text-navy-800 underline-offset-4 hover:underline">Sale Requests</Link> page.
        </p>
      </div>

      {banner && (
        <p className="mb-6 flex items-center gap-3 rounded-2xl border border-teal-500/30 bg-teal-500/5 px-5 py-3 text-sm text-teal-700" role="status">
          {doneKey === 'rejected' ? <XCircle className="h-5 w-5 shrink-0" /> : <CheckCircle2 className="h-5 w-5 shrink-0" />} {banner}
        </p>
      )}
      {errorBanner && <p className="mb-6 rounded-2xl border border-coral-500/40 bg-coral-500/10 px-5 py-3 text-sm text-coral-700" role="alert">{errorBanner}</p>}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={href({ status: t.key, page: 1 })}
              aria-current={tab === t.key ? 'page' : undefined}
              className={`rounded-full px-4 py-2 text-xs font-semibold transition ${tab === t.key ? 'bg-navy-900 text-white shadow-card' : 'bg-white text-navy-800 hover:bg-navy-50'}`}
            >
              {t.label} <span className="ml-1 opacity-70">{countFor(t.key)}</span>
            </Link>
          ))}
        </nav>

        <form method="get" action="/ceo/approvals" className="flex gap-2" role="search">
          {tab !== 'PENDING' ? <input type="hidden" name="status" value={tab} /> : null}
          <input name="q" defaultValue={q} placeholder="Search ID, title or place" className="input w-60" aria-label="Search approvals" />
          <button type="submit" className="btn-primary btn-sm" aria-label="Search"><Search className="h-4 w-4" /></button>
        </form>
      </div>

      {rows.length === 0 ? (
        <div className="card mt-6 px-6 py-16 text-center">
          <ClipboardCheck className="mx-auto h-10 w-10 text-navy-300" />
          <h2 className="mt-4 font-display text-xl">{tab === 'PENDING' && !q ? 'Nothing waiting for approval' : 'No records found'}</h2>
          <p className="mt-2 text-sm text-slate-600">{q ? 'Try a different search.' : 'New worker submissions will appear here.'}</p>
          {(q || tab !== 'PENDING') && <Link href="/ceo/approvals" className="btn-outline mt-6">Back to pending</Link>}
        </div>
      ) : (
        <div className="card mt-6 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="bg-navy-900 text-xs uppercase tracking-wider text-white">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">Photo</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Property ID</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Title</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Category</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Location</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Submitted by</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Submitted</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Status</th>
                  <th scope="col" className="px-4 py-3"><span className="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-100">
                {rows.map((r) => {
                  const cover = coverOf(r);
                  const thumb = cover ? urls[cover] : '';
                  const who = r.submittedBy ? nameOf.get(r.submittedBy.toString()) : null;
                  const st = STATUS_STYLE[r.status] ?? STATUS_STYLE.PENDING;
                  return (
                    <tr key={r.propertyId} className="transition hover:bg-mist/70">
                      <td className="px-4 py-3">
                        <div className="h-12 w-16 overflow-hidden rounded-lg bg-mist">
                          {thumb ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={thumb} alt="" className="h-full w-full object-cover" loading="lazy" />
                          ) : null}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-semibold">
                        <Link href={`/ceo/approvals/${r.propertyId}`} prefetch={false} className="text-navy-800 underline-offset-4 hover:underline">{r.propertyId}</Link>
                      </td>
                      <td className="max-w-[220px] truncate px-4 py-3 text-navy-900">{r.title}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">{labelize(r.category)}</td>
                      <td className="px-4 py-3 text-slate-600">{[r.city, r.district].filter(Boolean).join(', ')}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">{who ? `${who.name}${who.workerId ? ` (${who.workerId})` : ''}` : '-'}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">{r.submittedAt ? fmtDate(r.submittedAt) : '-'}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex flex-wrap gap-1">
                          <span className={`badge ${st.cls}`}>{st.label}</span>
                          {r.isSold ? <span className="badge bg-coral-600 text-white">SOLD OUT</span> : null}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link href={`/ceo/approvals/${r.propertyId}`} prefetch={false} className={r.status === 'PENDING' ? 'btn-gold btn-sm' : 'btn-outline btn-sm'}>
                          {r.status === 'PENDING' ? 'Review' : 'Open'}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {totalPages > 1 && (
        <nav aria-label="Pagination" className="mt-8 flex items-center justify-center gap-3">
          {page > 1 ? <Link href={href({ page: page - 1 })} className="btn-outline btn-sm" rel="prev"><ChevronLeft className="h-4 w-4" /> Previous</Link> : null}
          <span className="text-xs font-semibold text-slate-600">Page {page} of {totalPages}</span>
          {page < totalPages ? <Link href={href({ page: page + 1 })} className="btn-outline btn-sm" rel="next">Next <ChevronRight className="h-4 w-4" /></Link> : null}
        </nav>
      )}
    </>
  );
}