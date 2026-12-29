import Link from 'next/link';
import { ArrowUpRight, BedDouble, ImageOff, MapPin, Maximize2 } from 'lucide-react';
import SoldOutSeal from '@/components/property/SoldOutSeal';
import { cn } from '@/components/ui/button';
import SafeImage from '@/components/ui/SafeImage';
import { formatArea, formatPrice, labelize, uniqueJoin } from '@/lib/format';
import type { PublicProperty } from '@/types';

interface Props {
  property: PublicProperty;
  /** Set on the first few cards of a page so their photos load first. */
  priority?: boolean;
}

function NoPhoto() {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-mist text-slate-400" aria-hidden="true">
      <ImageOff className="h-8 w-8" />
      <span className="text-xs font-semibold">Photos coming soon</span>
    </div>
  );
}

export default function PropertyCard({ property: p, priority = false }: Props) {
  const cover = p.images[0]?.url ?? '';
  const place = uniqueJoin([p.city, p.district]) || p.state;
  const price = formatPrice(p.price, p.priceOnRequest);
  const area = formatArea(p.area, p.areaUnit);
  const typeLabel = p.subtype ? labelize(p.subtype) : labelize(p.category);
  const rent = p.listingType === 'RENT';
  const showPerMonth = rent && !p.priceOnRequest && !!p.price;

  return (
    <article className="group card card-hover relative flex h-full flex-col overflow-hidden">
      {/* Photo */}
      <div className="relative aspect-[4/3] overflow-hidden bg-mist">
        <SafeImage
          src={cover}
          alt=""
          fill
          priority={priority}
          sizes="(min-width: 1280px) 25vw, (min-width: 640px) 50vw, 100vw"
          className={cn('object-cover transition duration-500 group-hover:scale-105', p.isSold && 'grayscale-[40%]')}
          fallback={<NoPhoto />}
        />

        <div className="absolute left-3 top-3 z-20 flex flex-wrap gap-1.5">
          <span className="badge-verified shadow-card">Verified</span>
          {rent ? <span className="badge bg-navy-900 text-white shadow-card">For rent</span> : null}
        </div>

        {p.isSold ? <SoldOutSeal size="md" /> : null}
      </div>

      {/* Details */}
      <div className="flex flex-1 flex-col p-5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-gold-700">
          {labelize(p.category)} <span className="text-slate-300">|</span> {typeLabel}
        </p>

        <h3 className="mt-1.5 font-display text-lg font-semibold leading-snug text-navy-900">
          {/* The empty "after" box stretches this link over the whole card. */}
          <Link
            href={`/property/${p.propertyId}`}
            className="line-clamp-2 outline-none after:absolute after:inset-0 after:content-[''] focus-visible:underline"
          >
            {p.title}
          </Link>
        </h3>

        <p className="mt-2 flex items-start gap-1.5 text-sm text-slate-600">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gold-600" aria-hidden="true" />
          <span className="line-clamp-1">{place}</span>
        </p>

        {area || p.bedrooms ? (
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-slate-600">
            {area ? (
              <li className="inline-flex items-center gap-1.5">
                <Maximize2 className="h-3.5 w-3.5 text-navy-400" aria-hidden="true" />
                <span className="sr-only">Area: </span>
                {area}
              </li>
            ) : null}
            {p.bedrooms ? (
              <li className="inline-flex items-center gap-1.5">
                <BedDouble className="h-3.5 w-3.5 text-navy-400" aria-hidden="true" />
                {p.bedrooms} {p.bedrooms === 1 ? 'bedroom' : 'bedrooms'}
              </li>
            ) : null}
          </ul>
        ) : null}

        <div className="mt-auto flex items-end justify-between gap-3 border-t border-navy-100 pt-4">
          <div className="min-w-0">
            <p className={cn('truncate font-display text-xl font-semibold', p.isSold ? 'text-slate-400 line-through' : 'text-navy-900')}>
              {price}
            </p>
            {showPerMonth ? <p className="text-[11px] text-slate-500">per month</p> : null}
          </div>
          {/* A label only. The title link above already covers the whole card. */}
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-navy-800 transition group-hover:text-gold-700">
            Details <ArrowUpRight className="h-4 w-4 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
          </span>
        </div>
      </div>
    </article>
  );
}