import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, FolderOpen, Search } from 'lucide-react';
import PageHeader from '@/components/worker/PageHeader';
import StatusBadge from '@/components/worker/StatusBadge';
import { PROPERTY_STATUSES } from '@/lib/constants';
import { formatDate, labelize, uniqueJoin } from '@/lib/format';
import { listWorkerProperties } from '@/lib/worker-queries';
import { requireWorker } from '@/lib/worker-session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'My Uploads' };

interface PageProps {
  searchParams: { status?: string | string[]; q?: string | string[]; page?: string | string[] };
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

const TABS = [
  { key: 'ALL', label: 'All' },
  { key: 'PENDING', label: 'Pending' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'NEEDS_CORRECTION', label: 'Needs correction' },
] as const;

export default async function MyUploadsPage({ searchParams }: PageProps) {
  const user = await requireWorker();

  const rawStatus = first(searchParams.status).toUpperCase();
  const status = (PROPERTY_STATUSES as readonly string[]).includes(rawStatus) && rawStatus !== 'DRAFT' ? rawStatus : 'ALL';
  const q = first(searchParams.q).trim().slice(0, 60);
  const page = Math.max(1, Math.min(500, parseInt(first(searchParams.page), 10) || 1));

  const result = await listWorkerProperties(user.id, { status: status === 'ALL' ? undefined : status, q, page });

  const countFor = (key: string) =>
    key === 'ALL'
      ? result.counts.PENDING + result.counts.APPROVED + result.counts.REJECTED + result.counts.NEEDS_CORRECTION
      : result.counts[key as keyof typeof result.counts];

  const href = (opts: { status?: string; page?: number }) => {
    const p = new URLSearchParams();
    const s = opts.status ?? status;
    if (s !== 'ALL') p.set('status', s);
    if (q) p.set('q', q);
    if (opts.page && opts.page > 1) p.set('page', String(opts.page));
    const qs = p.toString();
    return qs ? `/worker/my-uploads?${qs}` : '/worker/my-uploads';
  };

  return (
    <>
      <PageHeader title="My uploads" subtitle="Everything you have submitted, with the CEO's decision and feedback." />

      <div className="flex flex-wrap items-center justify-between gap-4">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={href({ status: t.key, page: 1 })}
              aria-current={status === t.key ? 'page' : undefined}
              className={`rounded-full px-4 py-2 text-xs font-semibold transition ${status === t.key ? 'bg-navy-900 text-white shadow-card' : 'bg-white text-navy-800 hover:bg-navy-50'}`}
            >
              {t.label} <span className="ml-1 opacity-70">{countFor(t.key)}</span>
            </Link>
          ))}
        </nav>

        {/* Plain GET form: works without JavaScript */}
        <form method="get" action="/worker/my-uploads" className="flex gap-2" role="search">
          {status !== 'ALL' ? <input type="hidden" name="status" value={status} /> : null}
          <input name="q" defaultValue={q} placeholder="Search ID or title" className="input w-56" aria-label="Search by property ID or title" />
          <button type="submit" className="btn-primary btn-sm" aria-label="Search"><Search className="h-4 w-4" /></button>
        </form>
      </div>

      {result.items.length === 0 ? (
        <div className="card mt-6 px-6 py-16 text-center">
          <FolderOpen className="mx-auto h-10 w-10 text-navy-300" />
          <h2 className="mt-4 font-display text-xl">Nothing to show</h2>
          <p className="mt-2 text-sm text-slate-600">{q || status !== 'ALL' ? 'No records match this filter.' : 'Your submitted properties will appear here.'}</p>
          {q || status !== 'ALL' ? <Link href="/worker/my-uploads" className="btn-outline mt-6">Clear filters</Link> : <Link href="/worker/new-property" className="btn-gold mt-6">Add a property</Link>}
        </div>
      ) : (
        <div className="card mt-6 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-navy-900 text-xs uppercase tracking-wider text-white">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">Property ID</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Title</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Category</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Location</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Submitted</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Status</th>
                  <th scope="col" className="px-4 py-3 font-semibold">CEO feedback</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Owner phone</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-100">
                {result.items.map((p) => (
                  <tr key={p.propertyId} className="transition hover:bg-mist/70">
                    <td className="whitespace-nowrap px-4 py-3 font-semibold">
                      <Link href={`/worker/my-uploads/${p.propertyId}`} className="text-navy-800 underline-offset-4 hover:underline">{p.propertyId}</Link>
                    </td>
                    <td className="max-w-[200px] truncate px-4 py-3 text-navy-900">{p.title}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600">{labelize(p.category)}</td>
                    <td className="px-4 py-3 text-slate-600">{uniqueJoin([p.city, p.district])}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600">{p.submittedAt ? formatDate(p.submittedAt) : '-'}</td>
                    <td className="px-4 py-3"><StatusBadge status={p.status} isSold={p.isSold} /></td>
                    <td className="max-w-[220px] px-4 py-3 text-xs text-slate-600">{p.feedback ? <span className="line-clamp-2">{p.feedback}</span> : <span className="text-slate-400">-</span>}</td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600">{p.ownerPhoneMasked || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {result.totalPages > 1 && (
        <nav aria-label="Pagination" className="mt-8 flex items-center justify-center gap-3">
          {result.page > 1 ? <Link href={href({ page: result.page - 1 })} className="btn-outline btn-sm" rel="prev"><ChevronLeft className="h-4 w-4" /> Previous</Link> : null}
          <span className="text-xs font-semibold text-slate-600">Page {result.page} of {result.totalPages}</span>
          {result.page < result.totalPages ? <Link href={href({ page: result.page + 1 })} className="btn-outline btn-sm" rel="next">Next <ChevronRight className="h-4 w-4" /></Link> : null}
        </nav>
      )}

      <p className="mt-6 text-xs text-slate-500">Owner name and the full phone number are never sent to your browser. Only a masked phone is shown.</p>
    </>
  );
}