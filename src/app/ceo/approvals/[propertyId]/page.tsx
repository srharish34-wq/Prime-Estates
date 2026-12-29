
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import ApprovalPanel from '@/components/ceo/ApprovalPanel';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  ExternalLink,
  Lock,
  MapPin,
  XCircle,
} from 'lucide-react';
import SoldOutSeal from '@/components/property/SoldOutSeal';
import { audit } from '@/lib/audit';
import { decrypt } from '@/lib/crypto';
import { connectDB } from '@/lib/db';
import { requireCeo } from '@/lib/rbac';
import { signedUrlsFor } from '@/lib/supabase';
import AuditLog from '@/models/AuditLog';
import OwnerContact from '@/models/OwnerContact';
import Property from '@/models/Property';
import User from '@/models/User';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Review property' };

const PROPERTY_ID = /^PE-\d{4}-\d{5}$/;

type Id = { toString(): string };

interface RawImage {
  path?: string;
  publicUrl?: string;
  isCover?: boolean;
}

interface RawProperty {
  _id: Id;
  propertyId: string;
  title: string;
  category: string;
  subtype?: string;
  listingType?: string;
  description?: string;
  price?: number | null;
  priceOnRequest?: boolean;
  area?: number | null;
  areaUnit?: string;
  bedrooms?: number | null;
  features?: string[];
  state: string;
  district: string;
  city?: string;
  address?: string;
  landmark?: string;
  images?: RawImage[];
  status: string;
  source?: string;
  rejectionReason?: string;
  correctionNote?: string;
  isSold?: boolean;
  soldAt?: Date | null;
  submittedBy?: Id | null;
  submittedAt?: Date | null;
  reviewedAt?: Date | null;
  createdAt: Date;
}

/* ---------- formatting helpers ---------- */

const labelize = (v: string) =>
  v.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

const trim2 = (n: number) => String(Math.round(n * 100) / 100);

function formatPrice(
  price: number | null | undefined,
  onRequest?: boolean
): string {
  if (onRequest || !price || price <= 0) return 'Price on request';
  if (price >= 1e7) return `Rs. ${trim2(price / 1e7)} Cr`;
  if (price >= 1e5) return `Rs. ${trim2(price / 1e5)} Lakh`;
  return `Rs. ${price.toLocaleString('en-IN')}`;
}

const UNITS: Record<string, string> = {
  SQFT: 'sq.ft',
  SQM: 'sq.m',
  CENT: 'cents',
  GROUND: 'grounds',
  ACRE: 'acres',
};

const formatArea = (a: number | null | undefined, u?: string) =>
  a
    ? `${a.toLocaleString('en-IN')} ${
        UNITS[u ?? 'SQFT'] ?? (u ?? '').toLowerCase()
      }`
    : '';

const fmtDateTime = (d: Date | string) =>
  new Date(d).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

/* ---------- page configuration ---------- */

const ACTION_TEXT: Record<string, string> = {
  PROPERTY_SUBMITTED: 'Submitted for review',
  PROPERTY_APPROVED: 'Approved and published',
  PROPERTY_REJECTED: 'Rejected',
  PROPERTY_CHANGES_REQUESTED: 'Changes requested',
  OWNER_CONTACT_VIEWED: 'Owner contact viewed',
  PROPERTY_SOLD: 'Marked as sold out',
  PROPERTY_AVAILABLE: 'Marked as available again',
};

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  PENDING: {
    label: 'Pending review',
    cls: 'bg-gold-300 text-navy-950',
  },
  NEEDS_CORRECTION: {
    label: 'Needs correction',
    cls: 'bg-violet-500 text-white',
  },
  REJECTED: {
    label: 'Rejected',
    cls: 'bg-coral-500 text-white',
  },
  APPROVED: {
    label: 'Approved',
    cls: 'bg-emerald-500 text-white',
  },
};

interface PageProps {
  params: { propertyId: string };
  searchParams: { [key: string]: string | string[] | undefined };
}

export default async function ApprovalDetailPage({
  params,
  searchParams,
}: PageProps) {
  const ceo = await requireCeo();

  let decoded: string;

  try {
    decoded = decodeURIComponent(params.propertyId);
  } catch {
    notFound();
  }

  const propertyId = decoded.trim().toUpperCase();

  if (!PROPERTY_ID.test(propertyId)) notFound();

  await connectDB();

  // Drafts are private to the worker, so they are not shown here.
  const p = await Property.findOne({
    propertyId,
    status: { $ne: 'DRAFT' },
  }).lean<RawProperty | null>();

  if (!p) notFound();

  const paths = (p.images ?? [])
    .map((i) => i.path)
    .filter((x): x is string => !!x);

  const [submitter, owner, urls] = await Promise.all([
    p.submittedBy
      ? User.findById(p.submittedBy)
          .select('name workerId phone')
          .lean<{ name: string; workerId?: string; phone?: string } | null>()
      : Promise.resolve(null),

    OwnerContact.findOne({ property: p._id })
      .select('ownerName ownerPhoneEnc ownerEmail')
      .lean<{
        ownerName?: string;
        ownerPhoneEnc?: string;
        ownerEmail?: string;
      } | null>(),

    signedUrlsFor(paths),
  ]);

  // Owner details: decrypt, and record the view before displaying.
  let ownerPhone = '';
  let ownerUnreadable = false;

  if (owner?.ownerPhoneEnc) {
    try {
      ownerPhone = decrypt(owner.ownerPhoneEnc);
    } catch {
      ownerUnreadable = true;
    }
  }

  if (owner) {
    const recent = await AuditLog.findOne({
      actorId: ceo.id,
      action: 'OWNER_CONTACT_VIEWED',
      entityId: propertyId,
      createdAt: {
        $gte: new Date(Date.now() - 5 * 60 * 1000),
      },
    })
      .select('_id')
      .lean();

    if (!recent) {
      await audit({
        actorId: ceo.id,
        action: 'OWNER_CONTACT_VIEWED',
        entityType: 'Property',
        entityId: propertyId,
      });
    }
  }

  // History: saved events plus the dates stored on the record itself.
  const logs = await AuditLog.find({
    entityType: 'Property',
    entityId: propertyId,
  })
    .sort({ createdAt: 1 })
    .limit(60)
    .lean<
      {
        _id: Id;
        actorId?: Id | null;
        action: string;
        details?: { note?: string };
        createdAt: Date;
      }[]
    >();

  const actorIds = Array.from(
    new Set(
      logs
        .map((l) => l.actorId?.toString())
        .filter((v): v is string => !!v)
    )
  );

  const actors = actorIds.length
    ? await User.find({ _id: { $in: actorIds } })
        .select('name')
        .lean<{ _id: Id; name: string }[]>()
    : [];

  const actorName = new Map(
    actors.map((a) => [a._id.toString(), a.name])
  );

  const timeline: {
    key: string;
    label: string;
    at: Date;
    note?: string;
  }[] = [
    {
      key: 'created',
      label: 'Record created',
      at: p.createdAt,
    },
    ...(p.submittedAt &&
    !logs.some((l) => l.action === 'PROPERTY_SUBMITTED')
      ? [
          {
            key: 'submitted',
            label: 'Submitted for review',
            at: p.submittedAt,
          },
        ]
      : []),
    ...logs.map((l) => ({
      key: l._id.toString(),
      label: `${
        ACTION_TEXT[l.action] ?? labelize(l.action)
      }${
        l.actorId && actorName.get(l.actorId.toString())
          ? ` by ${actorName.get(l.actorId.toString())}`
          : ''
      }`,
      at: l.createdAt,
      note: l.details?.note,
    })),
  ].sort(
    (a, b) =>
      new Date(a.at).getTime() - new Date(b.at).getTime()
  );

  /* ---------- view data ---------- */

  const images = (p.images ?? [])
    .filter((i) => i.path && urls[i.path])
    .map((i) => ({
      path: i.path as string,
      url: urls[i.path as string],
    }))
    .sort(
      (a, b) =>
        Number(
          !!(p.images ?? []).find((x) => x.path === b.path)?.isCover
        ) -
        Number(
          !!(p.images ?? []).find((x) => x.path === a.path)?.isCover
        )
    );

  const cover = images[0];
  const others = images.slice(1);

  const status = STATUS_BADGE[p.status] ?? STATUS_BADGE.PENDING;
  const isCustomer = p.source === 'customer';

  const facts = [
    { label: 'Property ID', value: p.propertyId },
    { label: 'Category', value: labelize(p.category) },
    p.subtype
      ? { label: 'Type', value: labelize(p.subtype) }
      : null,
    {
      label: 'Listing',
      value: p.listingType === 'RENT' ? 'For rent' : 'For sale',
    },
    {
      label: 'Price',
      value: formatPrice(p.price, p.priceOnRequest),
    },
    p.area
      ? { label: 'Area', value: formatArea(p.area, p.areaUnit) }
      : null,
    p.bedrooms
      ? { label: 'Bedrooms', value: String(p.bedrooms) }
      : null,
    { label: 'Photos', value: String(images.length) },
  ].filter(
    (f): f is { label: string; value: string } => f !== null
  );

  const fullAddress = [
    p.address,
    p.landmark ? `Near ${p.landmark}` : '',
    p.city,
    p.district,
    p.state,
  ]
    .filter(
      (v, i, a) =>
        !!v &&
        a.findIndex(
          (x) => x?.toLowerCase() === v?.toLowerCase()
        ) === i
    )
    .join(', ');

  return (
    <>
      <nav
        aria-label="Breadcrumb"
        className="mb-4 text-xs text-slate-500"
      >
        <Link
          href="/ceo/approvals"
          className="hover:text-navy-900"
        >
          Property approvals
        </Link>{' '}
        <span aria-hidden="true">/</span>{' '}
        <span className="text-navy-900">{p.propertyId}</span>
      </nav>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-3xl">{p.title}</h1>
          <p className="mt-1 text-sm text-slate-600">
            {p.propertyId} |{' '}
            {isCustomer
              ? 'Customer sale request'
              : submitter
                ? `Submitted by ${submitter.name}${
                    submitter.workerId
                      ? ` (${submitter.workerId})`
                      : ''
                  }`
                : 'Submitted by a worker'}
            {p.submittedAt
              ? ` | ${fmtDateTime(p.submittedAt)}`
              : ''}
          </p>
        </div>

        <span className="inline-flex flex-wrap gap-1">
          <span className={`badge ${status.cls}`}>
            {status.label}
          </span>
          {p.isSold ? (
            <span className="badge bg-coral-600 text-white">
              SOLD OUT
            </span>
          ) : null}
        </span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        {/* LEFT: property details */}
        <div className="min-w-0 space-y-6">
          <section
            className="card overflow-hidden p-3"
            aria-label="Photos"
          >
            {cover ? (
              <>
                <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-mist">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={cover.url}
                    alt={`Cover photo of ${p.title}`}
                    className="h-full w-full object-cover"
                  />
                  {p.isSold ? <SoldOutSeal size="lg" /> : null}
                </div>

                {others.length > 0 && (
                  <ul className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6">
                    {others.map((img, i) => (
                      <li key={img.path}>
                        <a
                          href={img.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block aspect-square overflow-hidden rounded-lg bg-mist"
                          aria-label={`Open photo ${i + 2} full size`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={img.url}
                            alt={`Photo ${i + 2}`}
                            className="h-full w-full object-cover transition hover:scale-105"
                            loading="lazy"
                          />
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <div className="flex aspect-[16/10] items-center justify-center rounded-xl bg-mist text-sm text-slate-400">
                No photos were uploaded
              </div>
            )}
          </section>

          <section
            className="card p-6"
            aria-label="Property details"
          >
            <h2 className="font-display text-xl">Details</h2>

            <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-navy-100 bg-navy-100 sm:grid-cols-4">
              {facts.map((f) => (
                <div
                  key={f.label}
                  className="bg-white px-4 py-3"
                >
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {f.label}
                  </dt>
                  <dd className="mt-1 text-sm font-semibold text-navy-900">
                    {f.value}
                  </dd>
                </div>
              ))}
            </dl>

            {p.description ? (
              <p className="mt-5 whitespace-pre-line text-sm leading-relaxed text-slate-600">
                {p.description}
              </p>
            ) : null}

            {p.features && p.features.length > 0 && (
              <div className="mt-5 flex flex-wrap gap-2">
                {p.features.map((f) => (
                  <span
                    key={f}
                    className="badge bg-navy-50 text-navy-700"
                  >
                    {f}
                  </span>
                ))}
              </div>
            )}

            <p className="mt-5 flex items-start gap-2 text-sm text-slate-600">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gold-600" />
              {fullAddress}
            </p>
          </section>
        </div>

        {/* RIGHT: owner, decision, history */}
        <aside className="space-y-6">
          <section
            className="rounded-2xl border-2 border-gold-300 bg-gold-50 p-5"
            aria-label="Owner details"
          >
            <h2 className="flex items-center gap-2 font-display text-base text-gold-900">
              <Lock className="h-4 w-4" />
              Owner details (CEO only)
            </h2>

            {owner ? (
              <dl className="mt-4 space-y-3 text-sm">
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-gold-800/70">
                    {isCustomer ? 'Customer name' : 'Owner name'}
                  </dt>
                  <dd className="mt-0.5 font-semibold text-gold-900">
                    {owner.ownerName || '-'}
                  </dd>
                </div>

                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-gold-800/70">
                    {isCustomer ? 'Customer phone' : 'Owner phone'}
                  </dt>
                  <dd className="mt-0.5 font-mono font-semibold text-gold-900">
                    {ownerUnreadable
                      ? 'Could not be decrypted'
                      : ownerPhone
                        ? (
                            <a
                              href={`tel:+91${ownerPhone
                                .replace(/\D/g, '')
                                .slice(-10)}`}
                              className="underline-offset-4 hover:underline"
                            >
                              {ownerPhone}
                            </a>
                          )
                        : '-'}
                  </dd>
                </div>

                {owner.ownerEmail ? (
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wider text-gold-800/70">
                      Email
                    </dt>
                    <dd className="mt-0.5 break-all font-semibold text-gold-900">
                      {owner.ownerEmail}
                    </dd>
                  </div>
                ) : null}
              </dl>
            ) : (
              <p className="mt-3 text-sm text-gold-900">
                No owner contact was saved for this record.
              </p>
            )}

            <p className="mt-4 text-xs text-gold-800/80">
              Every time you open this page, a record of the view
              is saved in the audit log.
            </p>
          </section>

          {/* Decision */}
          {p.status === 'PENDING' ? (
            <section
              className="card p-5"
              aria-label="Your decision"
            >
              <h2 className="font-display text-base">
                Your decision
              </h2>

              {isCustomer && (
                <p className="mt-2 text-xs text-slate-500">
                  This is a customer sale request. Call the customer
                  to confirm the details before approving.
                </p>
              )}

              <div className="mt-4">
                <ApprovalPanel
                  propertyId={p.propertyId}
                  isCustomer={isCustomer}
                />
              </div>
            </section>
          ) : (
            <section
              className="card p-5"
              aria-label="Status"
            >
              {p.status === 'APPROVED' && (
                <>
                  <p className="flex items-center gap-2 text-sm font-semibold text-emerald-700">
                    <CheckCircle2 className="h-5 w-5" />
                    {p.isSold
                      ? 'Approved and sold out'
                      : 'Approved and live on the website'}
                  </p>

                  {p.reviewedAt ? (
                    <p className="mt-1 text-xs text-slate-500">
                      Approved on {fmtDateTime(p.reviewedAt)}
                    </p>
                  ) : null}

                  <div className="mt-4 flex flex-wrap gap-2">
                    <a
                      href={`/property/${p.propertyId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-outline btn-sm"
                    >
                      <ExternalLink className="h-4 w-4" />
                      View on website
                    </a>

                    <Link
                      href="/ceo/sold-out"
                      className="btn-outline btn-sm"
                    >
                      <Ban className="h-4 w-4" />
                      Sold out page
                    </Link>
                  </div>
                </>
              )}

              {p.status === 'REJECTED' && (
                <>
                  <p className="flex items-center gap-2 text-sm font-semibold text-coral-700">
                    <XCircle className="h-5 w-5" />
                    Rejected
                  </p>
                  <p className="mt-2 text-sm text-slate-600">
                    {p.rejectionReason || 'No reason was recorded.'}
                  </p>
                </>
              )}

              {p.status === 'NEEDS_CORRECTION' && (
                <>
                  <p className="flex items-center gap-2 text-sm font-semibold text-violet-700">
                    <Clock className="h-5 w-5" />
                    Waiting for the worker
                  </p>
                  <p className="mt-2 text-sm text-slate-600">
                    {p.correctionNote || 'A correction was requested.'}
                  </p>
                  <p className="mt-2 text-xs text-slate-500">
                    It will appear in your pending list again when
                    the worker resubmits.
                  </p>
                </>
              )}
            </section>
          )}

          <section className="card p-5" aria-label="History">
            <h2 className="font-display text-base">History</h2>

            <ol className="mt-4 space-y-4 border-l border-navy-100 pl-4">
              {timeline.map((t) => (
                <li key={t.key} className="relative">
                  <span
                    className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-gold-500 ring-4 ring-white"
                    aria-hidden="true"
                  />

                  <p className="text-sm font-semibold text-navy-900">
                    {t.label}
                  </p>

                  {t.note ? (
                    <p className="mt-0.5 text-xs text-slate-600">
                      &ldquo;{t.note}&rdquo;
                    </p>
                  ) : null}

                  <p className="text-xs text-slate-500">
                    {fmtDateTime(t.at)}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </>
  );
}
