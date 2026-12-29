import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, SearchX, X } from 'lucide-react';
import PropertyCard from '@/components/property/PropertyCard';
import PropertyFilters, { SortSelect } from '@/components/property/PropertyFilters';
import {
  hasActiveFilters,
  listPublicProperties,
  parsePropertyFilters,
  type SearchParams,
} from '@/lib/public-queries';
import { formatPrice, labelize } from '@/lib/format';
import type { PropertyFilters as Filters, PropertyListResult } from '@/types';

interface PageProps {
  searchParams: SearchParams;
}

const placeOf = (f: Filters) => f.city || f.district || f.state || '';

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const f = parsePropertyFilters(searchParams);
  const place = placeOf(f);
  const filtered = hasActiveFilters(f) || (f.page ?? 1) > 1;

  return {
    title: place ? `Properties in ${place}` : 'Buy Properties',
    description: place
      ? `Browse verified residential, commercial and industrial properties in ${place} with Prime Estates.`
      : 'Search verified residential, commercial and industrial properties across Tamil Nadu, Kerala, Karnataka, Telangana and Maharashtra.',
    alternates: { canonical: '/buy' },
    // Filtered pages are duplicates for Google, so keep them out of search results.
    robots: filtered ? { index: false, follow: true } : undefined,
  };
}

/* ---------- link helpers (keep the visitor's other filters) ---------- */
function hrefFor(sp: SearchParams, opts: { drop?: string[]; page?: number } = {}) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (v === undefined || k === 'page' || opts.drop?.includes(k)) continue;
    (Array.isArray(v) ? v : [v]).forEach((x) => params.append(k, x));
  }
  if (opts.page && opts.page > 1) params.set('page', String(opts.page));
  const qs = params.toString();
  return qs ? `/buy?${qs}` : '/buy';
}

function pageList(current: number, total: number): (number | '…')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const wanted = new Set([1, total, current - 1, current, current + 1]);
  const sorted = Array.from(wanted)
    .filter((p) => p >= 1 && p <= total)
    .sort((a, b) => a - b);
  const out: (number | '…')[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push('…');
    out.push(p);
  });
  return out;
}

function activeChips(f: Filters, sp: SearchParams) {
  const chips: { label: string; href: string }[] = [];
  const add = (label: string, keys: string[]) => chips.push({ label, href: hrefFor(sp, { drop: keys }) });

  if (f.state) add(f.state, ['state', 'district', 'city']);
  if (f.district) add(f.district, ['district', 'city']);
  if (f.city) add(f.city, ['city']);
  if (f.category) add(labelize(f.category), ['category', 'subtype']);
  if (f.subtype) add(labelize(f.subtype), ['subtype']);
  if (f.listingType) add(f.listingType === 'RENT' ? 'For rent' : 'For sale', ['listingType']);
  if (f.bedrooms !== undefined) add(`${f.bedrooms}+ bedrooms`, ['bedrooms']);
  if (f.minPrice !== undefined || f.maxPrice !== undefined) {
    const lo = f.minPrice !== undefined ? formatPrice(f.minPrice) : 'Any';
    const hi = f.maxPrice !== undefined ? formatPrice(f.maxPrice) : 'Any';
    add(`Budget: ${lo} to ${hi}`, ['minPrice', 'maxPrice']);
  }
  if (f.availability === 'available') add('Available only', ['availability']);
  if (f.availability === 'sold') add('Sold out only', ['availability']);
  if (f.q) add(`"${f.q}"`, ['q']);
  return chips;
}

export default async function BuyPage({ searchParams }: PageProps) {
  const filters = parsePropertyFilters(searchParams);

  let result: PropertyListResult | null = null;
  try {
    result = await listPublicProperties(filters);
  } catch (err) {
    console.error('[buy] could not load properties:', err);
  }

  const place = placeOf(filters);
  const chips = activeChips(filters, searchParams);

  return (
    <>
      {/* Page header */}
      <section className="bg-navy-gradient py-12 text-white">
        <div className="container">
          <nav aria-label="Breadcrumb" className="text-xs text-white/70">
            <Link href="/" className="hover:text-white">Home</Link> <span aria-hidden="true">/</span>{' '}
            <span className="text-white">Buy Properties</span>
          </nav>
          <h1 className="mt-3 font-display text-3xl !text-white sm:text-4xl">
            {place ? `Properties in ${place}` : 'Buy Properties'}
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-white/80">
            Every property below has been verified and approved by the Prime Estates team.
          </p>
        </div>
      </section>

      <div className="container grid gap-8 py-10 lg:grid-cols-[300px_1fr]">
        <aside aria-label="Search filters">
          <PropertyFilters initial={filters} />
        </aside>

        <section aria-live="polite">
          {result === null ? (
            <div className="card px-6 py-16 text-center">
              <h2 className="font-display text-xl">We could not load properties right now</h2>
              <p className="mt-2 text-sm text-slate-600">Please refresh the page or try again in a minute.</p>
              <Link href="/buy" className="btn-primary mt-6">Refresh</Link>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-slate-600">
                  <strong className="text-navy-900">{result.total.toLocaleString('en-IN')}</strong>{' '}
                  {result.total === 1 ? 'property' : 'properties'} found
                </p>
                <SortSelect value={filters.sort ?? 'newest'} />
              </div>

              {chips.length > 0 && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {chips.map((c) => (
                    <Link
                      key={c.label}
                      href={c.href}
                      className="inline-flex items-center gap-1.5 rounded-full bg-navy-50 px-3 py-1.5 text-xs font-semibold text-navy-800 transition hover:bg-navy-100"
                      aria-label={`Remove filter ${c.label}`}
                    >
                      {c.label} <X className="h-3 w-3" />
                    </Link>
                  ))}
                  <Link href="/buy" className="text-xs font-semibold text-coral-600 hover:underline">
                    Clear all
                  </Link>
                </div>
              )}

              {result.items.length > 0 ? (
                <div className="mt-6 grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
                  {result.items.map((p, i) => (
                    <PropertyCard key={p.propertyId} property={p} priority={i < 3} />
                  ))}
                </div>
              ) : (
                <div className="card mt-6 px-6 py-16 text-center">
                  <SearchX className="mx-auto h-10 w-10 text-navy-300" />
                  <h2 className="mt-4 font-display text-xl">No properties match your search</h2>
                  <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
                    Try removing a filter, or tell us what you need and our team will search for you.
                  </p>
                  <div className="mt-6 flex flex-wrap justify-center gap-3">
                    <Link href="/buy" className="btn-primary">Clear filters</Link>
                    <Link href="/contact" className="btn-outline">Contact us</Link>
                  </div>
                </div>
              )}

              {result.totalPages > 1 && (
                <nav aria-label="Pagination" className="mt-10 flex flex-wrap items-center justify-center gap-2">
                  {result.page > 1 && (
                    <Link
                      href={hrefFor(searchParams, { page: result.page - 1 })}
                      className="btn-outline btn-sm"
                      rel="prev"
                    >
                      <ChevronLeft className="h-4 w-4" /> Previous
                    </Link>
                  )}
                  {pageList(result.page, result.totalPages).map((p, i) =>
                    p === '…' ? (
                      <span key={`gap-${i}`} className="px-1 text-slate-400">…</span>
                    ) : (
                      <Link
                        key={p}
                        href={hrefFor(searchParams, { page: p })}
                        aria-current={p === result!.page ? 'page' : undefined}
                        className={
                          p === result!.page
                            ? 'flex h-9 w-9 items-center justify-center rounded-full bg-navy-900 text-sm font-semibold text-white'
                            : 'flex h-9 w-9 items-center justify-center rounded-full text-sm font-semibold text-navy-800 hover:bg-navy-50'
                        }
                      >
                        {p}
                      </Link>
                    ),
                  )}
                  {result.page < result.totalPages && (
                    <Link
                      href={hrefFor(searchParams, { page: result.page + 1 })}
                      className="btn-outline btn-sm"
                      rel="next"
                    >
                      Next <ChevronRight className="h-4 w-4" />
                    </Link>
                  )}
                </nav>
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}