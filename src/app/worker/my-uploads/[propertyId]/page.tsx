import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AlertTriangle, Ban, CheckCircle2, Clock, FileEdit, Lock, MapPin, XCircle } from 'lucide-react';
import PageHeader from '@/components/worker/PageHeader';
import StatusBadge from '@/components/worker/StatusBadge';
import DeleteDraftButton from '@/components/worker/DeleteDraftButton';
import SoldOutSeal from '@/components/property/SoldOutSeal';
import { EDITABLE_STATUSES } from '@/lib/constants';
import { formatArea, formatDateTime, formatPrice, labelize, uniqueJoin } from '@/lib/format';
import { getWorkerProperty } from '@/lib/worker-queries';
import { requireWorker } from '@/lib/worker-session';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: { propertyId: string };
  searchParams: { submitted?: string | string[] };
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  return { title: params.propertyId };
}

export default async function WorkerPropertyPage({ params, searchParams }: PageProps) {
  const user = await requireWorker();
  const p = await getWorkerProperty(user.id, params.propertyId);
  if (!p) notFound();

  const justSubmitted = (Array.isArray(searchParams.submitted) ? searchParams.submitted[0] : searchParams.submitted) === '1';
  const editable = EDITABLE_STATUSES.includes(p.status);
  const cover = p.images.find((i) => i.url);
  const others = p.images.filter((i) => i.url && i !== cover);

  const facts = [
    { label: 'Property ID', value: p.propertyId },
    { label: 'Category', value: labelize(p.category) },
    p.subtype ? { label: 'Type', value: labelize(p.subtype) } : null,
    { label: 'Listing', value: p.listingType === 'RENT' ? 'For rent' : 'For sale' },
    { label: 'Price', value: formatPrice(p.price, p.priceOnRequest) },
    p.area ? { label: 'Area', value: formatArea(p.area, p.areaUnit) } : null,
    p.bedrooms ? { label: 'Bedrooms', value: String(p.bedrooms) } : null,
  ].filter((f): f is { label: string; value: string } => f !== null);

  const timeline = [
    { label: 'Created', at: p.createdAt },
    p.submittedAt ? { label: 'Submitted for approval', at: p.submittedAt } : null,
    p.reviewedAt ? { label: 'Reviewed by CEO', at: p.reviewedAt } : null,
    p.soldAt ? { label: 'Marked as sold out', at: p.soldAt } : null,
  ].filter((t): t is { label: string; at: string } => t !== null);

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-4 text-xs text-slate-500">
        <Link href="/worker/my-uploads" className="hover:text-navy-900">My uploads</Link> <span aria-hidden="true">/</span>{' '}
        <span className="text-navy-900">{p.propertyId}</span>
      </nav>

      <PageHeader title={p.title} subtitle={`${p.propertyId} | ${uniqueJoin([p.city, p.district, p.state])}`}>
        <StatusBadge status={p.status} isSold={p.isSold} />
      </PageHeader>

      {justSubmitted && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-teal-500/30 bg-teal-500/5 px-5 py-4 text-sm text-teal-700" role="status">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" /> Submitted. The CEO has been notified and will review it soon.
        </div>
      )}

      {/* Status panel */}
      {p.isSold ? (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-coral-500/40 bg-coral-500/10 px-5 py-4 text-sm text-coral-700" role="status">
          <Ban className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">This property has been sold</p>
            {p.soldAt ? <p className="mt-1">Marked as sold out on {formatDateTime(p.soldAt)}.</p> : null}
          </div>
        </div>
      ) : null}

      {p.status === 'PENDING' && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-gold-300 bg-gold-50 px-5 py-4 text-sm text-gold-900">
          <Clock className="mt-0.5 h-5 w-5 shrink-0" /> Waiting for CEO review. You cannot edit it while it is pending.
        </div>
      )}
      {p.status === 'APPROVED' && !p.isSold && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 px-5 py-4 text-sm text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" /> Approved. This property is live on the website.
        </div>
      )}
      {p.status === 'REJECTED' && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-coral-500/40 bg-coral-500/10 px-5 py-4 text-sm text-coral-700" role="alert">
          <XCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div><p className="font-semibold">Rejected by the CEO</p><p className="mt-1">{p.feedback || 'No reason was given.'}</p></div>
        </div>
      )}
      {p.status === 'NEEDS_CORRECTION' && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-violet-300 bg-violet-50 px-5 py-4 text-sm text-violet-900" role="alert">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div><p className="font-semibold">The CEO asked for a correction</p><p className="mt-1">{p.feedback || 'Please review the details and submit again.'}</p></div>
        </div>
      )}

      {editable && (
        <div className="mb-6 flex flex-wrap gap-3">
          <Link href={`/worker/new-property?edit=${p.propertyId}`} className="btn-gold"><FileEdit className="h-4 w-4" /> {p.status === 'DRAFT' ? 'Continue editing' : 'Make the correction'}</Link>
          {p.status === 'DRAFT' ? <DeleteDraftButton propertyId={p.propertyId} redirectTo="/worker/drafts" /> : null}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-6">
          {/* Photos */}
          <section className="card overflow-hidden p-3" aria-label="Photos">
            {cover ? (
              <>
                <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-mist">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={cover.url} alt={`Cover photo of ${p.title}`} className="h-full w-full object-cover" />
                  {p.isSold ? <SoldOutSeal size="lg" /> : null}
                </div>
                {others.length > 0 && (
                  <ul className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6">
                    {others.map((img, i) => (
                      <li key={img.path}>
                        <a href={img.url} target="_blank" rel="noopener noreferrer" className="block aspect-square overflow-hidden rounded-lg bg-mist">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={img.url} alt={`Photo ${i + 2}`} className="h-full w-full object-cover transition hover:scale-105" loading="lazy" />
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <div className="flex aspect-[16/10] items-center justify-center rounded-xl bg-mist text-sm text-slate-400">No photos</div>
            )}
          </section>

          {/* Details */}
          <section className="card p-6" aria-label="Details">
            <h2 className="font-display text-xl">Details</h2>
            <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-navy-100 bg-navy-100 sm:grid-cols-3">
              {facts.map((f) => (
                <div key={f.label} className="bg-white px-4 py-3">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{f.label}</dt>
                  <dd className="mt-1 text-sm font-semibold text-navy-900">{f.value}</dd>
                </div>
              ))}
            </dl>
            {p.description ? <p className="mt-5 whitespace-pre-line text-sm leading-relaxed text-slate-600">{p.description}</p> : null}
            {p.features.length > 0 && (
              <div className="mt-5 flex flex-wrap gap-2">
                {p.features.map((f) => (<span key={f} className="badge bg-navy-50 text-navy-700">{f}</span>))}
              </div>
            )}
            <p className="mt-5 flex items-start gap-2 text-sm text-slate-600">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gold-600" />
              <span>{[p.address, p.landmark ? `Near ${p.landmark}` : '', uniqueJoin([p.city, p.district, p.state])].filter(Boolean).join(', ')}</span>
            </p>
          </section>
        </div>

        <aside className="space-y-6">
          {/* Owner (hidden) */}
          <section className="rounded-2xl border border-gold-300 bg-gold-50 p-5" aria-label="Owner details">
            <h2 className="flex items-center gap-2 font-display text-base text-gold-900"><Lock className="h-4 w-4" /> Owner details</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div><dt className="text-[11px] font-semibold uppercase tracking-wider text-gold-800/70">Owner name</dt><dd className="mt-0.5 font-semibold text-gold-900">Hidden</dd></div>
              <div><dt className="text-[11px] font-semibold uppercase tracking-wider text-gold-800/70">Owner phone</dt><dd className="mt-0.5 font-mono font-semibold text-gold-900">{p.ownerPhoneMasked || (p.hasOwnerContact ? 'Saved (hidden)' : 'Not entered')}</dd></div>
            </dl>
            <p className="mt-4 text-xs text-gold-800/80">Only the CEO can see the owner name and the full phone number.</p>
          </section>

          {/* Timeline */}
          <section className="card p-5" aria-label="History">
            <h2 className="font-display text-base">History</h2>
            <ol className="mt-4 space-y-4 border-l border-navy-100 pl-4">
              {timeline.map((t) => (
                <li key={t.label} className="relative">
                  <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-gold-500 ring-4 ring-white" aria-hidden="true" />
                  <p className="text-sm font-semibold text-navy-900">{t.label}</p>
                  <p className="text-xs text-slate-500">{formatDateTime(t.at)}</p>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </>
  );
}