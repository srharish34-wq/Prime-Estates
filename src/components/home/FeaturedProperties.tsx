import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import PropertyCard from '@/components/property/PropertyCard';
import { cn } from '@/components/ui/button';
import type { PublicProperty } from '@/types';

/**
 * A "featured properties" block. Give it the list, it draws the section.
 * The home page currently writes this block inline. To use this component instead, see the snippet below the code.
 */

interface Props {
  properties: PublicProperty[];
  eyebrow?: string;
  title?: string;
  viewAllHref?: string;
  /** How many cards to show at most. */
  limit?: number;
  /** "mist" is the light blue-grey band, "white" is plain. */
  background?: 'mist' | 'white';
}

export default function FeaturedProperties({
  properties,
  eyebrow = 'Latest listings',
  title = 'Featured properties',
  viewAllHref = '/buy',
  limit = 8,
  background = 'mist',
}: Props) {
  const shown = properties.slice(0, Math.max(1, limit));

  return (
    <section className={cn('section', background === 'mist' && 'bg-mist')} aria-labelledby="featured-heading">
      <div className="container">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="section-eyebrow">{eyebrow}</p>
            <h2 id="featured-heading" className="section-title mt-2">{title}</h2>
            <div className="gold-rule" />
          </div>
          <Link href={viewAllHref} className="btn-outline btn-sm">
            View all properties <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        {shown.length > 0 ? (
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {shown.map((p) => (
              <PropertyCard key={p.propertyId} property={p} />
            ))}
          </div>
        ) : (
          <div className="card mt-10 px-6 py-14 text-center">
            <h3 className="font-display text-xl">New listings are being added</h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
              Tell us what you are looking for and our team will find the right property for you.
            </p>
            <Link href="/contact" className="btn-gold mt-6">Contact us</Link>
          </div>
        )}
      </div>
    </section>
  );
}