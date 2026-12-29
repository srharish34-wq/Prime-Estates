import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Ban, CheckCircle2, MapPin, MessageCircle, Phone, ShieldCheck } from 'lucide-react';
import EnquiryForm from '@/components/property/EnquiryForm';
import PropertyCard from '@/components/property/PropertyCard';
import PropertyGallery from '@/components/property/PropertyGallery';
import { getPublicProperty, getRelatedProperties } from '@/lib/public-queries';
import { formatArea, formatDate, formatPhone, formatPrice, labelize, uniqueJoin } from '@/lib/format';
import { SITE } from '@/lib/site-config';

export const revalidate = 60;

interface PageProps {
  params: { propertyId: string };
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const p = await getPublicProperty(params.propertyId).catch(() => null);
  if (!p) return { title: 'Property not found', robots: { index: false, follow: false } };

  const place = uniqueJoin([p.city, p.district, p.state]);
  const description = `${p.subtype ? labelize(p.subtype) : labelize(p.category)} in ${place}. ${p.description}`
    .replace(/\s+/g, ' ')
    .slice(0, 158);
  const cover = p.images[0]?.url;

  return {
    title: `${p.title} | ${place}`,
    description,
    alternates: { canonical: `/property/${p.propertyId}` },
    openGraph: {
      title: p.title,
      description,
      type: 'website',
      images: cover ? [{ url: cover }] : undefined,
    },
  };
}

export default async function PropertyPage({ params }: PageProps) {
  const p = await getPublicProperty(params.propertyId);
  if (!p) notFound();

  const related = await getRelatedProperties(p, 4);
  const place = uniqueJoin([p.city, p.district, p.state]);
  const price = formatPrice(p.price, p.priceOnRequest);
  const showPerMonth = p.listingType === 'RENT' && !p.priceOnRequest && p.price;

  const facts = [
    { label: 'Property ID', value: p.propertyId },
    { label: 'Category', value: labelize(p.category) },
    p.subtype ? { label: 'Type', value: labelize(p.subtype) } : null,
    { label: 'Listing', value: p.listingType === 'RENT' ? 'For rent' : 'For sale' },
    p.area ? { label: 'Area', value: formatArea(p.area, p.areaUnit) } : null,
    p.bedrooms ? { label: 'Bedrooms', value: String(p.bedrooms) } : null,
    { label: 'Listed on', value: formatDate(p.createdAt) },
  ].filter((f): f is { label: string; value: string } => f !== null);

  const phone = SITE.contact.phones[0];
  const waText = encodeURIComponent(`Hello Prime Estates, I am interested in "${p.title}" (${p.propertyId}).`);

  // Structured data for Google
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'RealEstateListing',
    name: p.title,
    url: `${SITE.url.replace(/\/$/, '')}/property/${p.propertyId}`,
    description: p.description.slice(0, 300),
    image: p.images.map((i) => i.url),
    datePosted: p.createdAt,
    ...(p.price && !p.priceOnRequest
      ? {
          offers: {
            '@type': 'Offer',
            price: p.price,
            priceCurrency: 'INR',
            availability: p.isSold ? 'https://schema.org/SoldOut' : 'https://schema.org/InStock',
          },
        }
      : {}),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />

      <div className="border-b border-navy-100/60 bg-mist">
        <nav aria-label="Breadcrumb" className="container py-3 text-xs text-slate-500">
          <Link href="/" className="hover:text-navy-900">Home</Link> <span aria-hidden="true">/</span>{' '}
          <Link href="/buy" className="hover:text-navy-900">Buy Properties</Link> <span aria-hidden="true">/</span>{' '}
          <span className="text-navy-900">{p.title}</span>
        </nav>
      </div>

      <div className="container grid gap-10 py-10 lg:grid-cols-[1fr_380px]">
        {/* LEFT: gallery + details */}
        <div className="min-w-0">
          <PropertyGallery images={p.images} title={p.title} isSold={p.isSold} />

          <div className="mt-8 flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="badge-verified">Verified by Prime Estates</span>
                {p.isSold && <span className="badge bg-coral-500 text-white">Sold out</span>}
              </div>
              <h1 className="mt-3 font-display text-3xl sm:text-4xl">{p.title}</h1>
              <p className="mt-2 flex items-center gap-1.5 text-sm text-slate-600">
                <MapPin className="h-4 w-4 text-gold-600" /> {place}
                {p.landmark ? <span className="text-slate-400"> | Near {p.landmark}</span> : null}
              </p>
            </div>
            <div className="text-right">
              <p className={`font-display text-3xl font-semibold ${p.isSold ? 'text-slate-400 line-through' : 'text-navy-900'}`}>
                {price}
              </p>
              {showPerMonth ? <p className="text-xs text-slate-500">per month</p> : null}
            </div>
          </div>

          {/* Key facts */}
          <dl className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-navy-100 bg-navy-100 sm:grid-cols-3">
            {facts.map((f) => (
              <div key={f.label} className="bg-white px-4 py-4">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{f.label}</dt>
                <dd className="mt-1 text-sm font-semibold text-navy-900">{f.value}</dd>
              </div>
            ))}
          </dl>

          {/* Description */}
          {p.description && (
            <section className="mt-10">
              <h2 className="font-display text-2xl">About this property</h2>
              <div className="gold-rule" />
              <p className="mt-5 whitespace-pre-line leading-relaxed text-slate-600">{p.description}</p>
            </section>
          )}

          {/* Features */}
          {p.features.length > 0 && (
            <section className="mt-10">
              <h2 className="font-display text-2xl">Features</h2>
              <div className="gold-rule" />
              <ul className="mt-5 grid gap-3 sm:grid-cols-2">
                {p.features.map((f) => (
                  <li key={f} className="flex items-center gap-2 text-sm text-navy-800">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-500" /> {f}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* RIGHT: enquiry */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="card p-6">
            {p.isSold ? (
              <div className="text-center">
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-coral-500/10">
                  <Ban className="h-7 w-7 text-coral-600" />
                </span>
                <h2 className="mt-4 font-display text-xl">This property is sold out</h2>
                <p className="mt-2 text-sm text-slate-600">
                  It is no longer available. We have similar properties, or we can search for you.
                </p>
                <Link href="/buy?availability=available" className="btn-primary mt-6 w-full">
                  Browse available properties
                </Link>
              </div>
            ) : (
              <>
                <h2 className="font-display text-xl">Interested in this property?</h2>
                <p className="mt-1 text-sm text-slate-600">Send an enquiry and our team will get back to you.</p>
                <div className="mt-5">
                  <EnquiryForm propertyId={p.propertyId} propertyTitle={p.title} />
                </div>
                <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
                  <span className="h-px flex-1 bg-navy-100" /> or <span className="h-px flex-1 bg-navy-100" />
                </div>
                <div className="grid gap-3">
                  <a href={`tel:+91${phone}`} className="btn-outline w-full">
                    <Phone className="h-4 w-4" /> Call {formatPhone(phone)}
                  </a>
                  <a
                    href={`https://wa.me/${SITE.contact.whatsapp}?text=${waText}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn w-full bg-[#25D366] text-white hover:brightness-95"
                  >
                    <MessageCircle className="h-4 w-4" /> WhatsApp us
                  </a>
                </div>
              </>
            )}
          </div>

          <p className="mt-4 flex items-start gap-2 rounded-xl bg-mist px-4 py-3 text-xs text-slate-600">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-500" />
            All enquiries are handled by the Prime Estates team. Owner contact details are kept private.
          </p>
        </aside>
      </div>

      {/* Related */}
      {related.length > 0 && (
        <section className="section bg-mist">
          <div className="container">
            <h2 className="section-title">Similar properties</h2>
            <div className="gold-rule" />
            <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {related.map((r) => (
                <PropertyCard key={r.propertyId} property={r} />
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  );
}