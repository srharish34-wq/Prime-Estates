import Link from 'next/link';
import { ArrowRight, PenLine, Quote } from 'lucide-react';
import Stars from '@/components/ui/Stars';
import type { PublicReview } from '@/types';

/**
 * Client reviews on the home page. Shows nothing at all until at least one review has been approved,
 * so there is never an empty box or a made-up review. Only the CEO-approved reviews arrive here.
 * No overall "average rating" is shown on purpose: the home page only receives the latest few reviews,
 * so an average of them would not be honest. The Reviews page shows the real summary.
 */

const MAX_SHOWN = 6;

export default function ReviewsSection({ reviews }: { reviews: PublicReview[] }) {
  if (!reviews || reviews.length === 0) return null;
  const shown = reviews.slice(0, MAX_SHOWN);

  return (
    <section className="section bg-mist" aria-labelledby="reviews-heading">
      <div className="container">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="section-eyebrow">Client reviews</p>
            <h2 id="reviews-heading" className="section-title mt-2">What our clients say</h2>
            <div className="gold-rule" />
          </div>
          <Link href="/reviews" className="btn-outline btn-sm">
            Read all reviews <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <ul className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {shown.map((r) => (
            <li key={r.id}>
              <figure className="card relative flex h-full flex-col p-6">
                <Quote className="absolute right-5 top-5 h-8 w-8 text-gold-200" aria-hidden="true" />
                <Stars rating={r.rating} size="sm" />
                <blockquote className="mt-4 flex-1">
                  <p className="line-clamp-[7] whitespace-pre-line text-sm leading-relaxed text-slate-600">{r.text}</p>
                </blockquote>
                <figcaption className="mt-5 flex items-center gap-3 border-t border-navy-100 pt-4">
                  <span
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-navy-900 font-display text-lg text-gold-300"
                    aria-hidden="true"
                  >
                    {r.name.charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-navy-900">{r.name}</span>
                    {r.location || r.note ? (
                      <span className="block truncate text-xs text-slate-500">{[r.location, r.note].filter(Boolean).join(' | ')}</span>
                    ) : null}
                  </span>
                </figcaption>
              </figure>
            </li>
          ))}
        </ul>

        <p className="mt-8 text-center text-sm text-slate-600">
          Worked with us?{' '}
          <Link href="/reviews#write-review" className="inline-flex items-center gap-1 font-semibold text-navy-800 underline-offset-4 hover:underline">
            <PenLine className="h-4 w-4" aria-hidden="true" /> Share your experience
          </Link>
        </p>
      </div>
    </section>
  );
}