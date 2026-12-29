import type { Metadata } from 'next';
import Link from 'next/link';
import { MessageSquareQuote, PenLine } from 'lucide-react';
import ReviewForm from '@/components/forms/ReviewForm';
import Stars from '@/components/ui/Stars';
import { getReviewsPage } from '@/lib/public-queries';
import { SITE } from '@/lib/site-config';

export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Client Reviews',
  description: `Read what clients say about working with ${SITE.name}.`,
  alternates: { canonical: '/reviews' },
};

export default async function ReviewsPage() {
  const { reviews, summary } = await getReviewsPage();
  const hasReviews = summary.total > 0;

  return (
    <>
      {/* Header + summary */}
      <section className="bg-navy-gradient py-14 text-white sm:py-20">
        <div className="container">
          <nav aria-label="Breadcrumb" className="text-xs text-white/70">
            <Link href="/" className="hover:text-white">Home</Link> <span aria-hidden="true">/</span>{' '}
            <span className="text-white">Client Reviews</span>
          </nav>
          <h1 className="mt-4 font-display text-4xl !text-white sm:text-5xl">What our clients say</h1>
          <p className="mt-3 max-w-2xl text-white/80">
            Honest feedback from people who have worked with {SITE.name}.
          </p>

          {hasReviews && (
            <div className="mt-10 grid gap-8 rounded-3xl bg-white/10 p-6 backdrop-blur-md sm:grid-cols-[auto_1fr] sm:p-8">
              <div className="text-center sm:text-left">
                <p className="font-display text-6xl font-semibold text-white">{summary.average.toFixed(1)}</p>
                <div className="mt-2 flex justify-center sm:justify-start">
                  <Stars rating={summary.average} size="lg" />
                </div>
                <p className="mt-2 text-sm text-white/75">
                  Based on {summary.total} {summary.total === 1 ? 'review' : 'reviews'}
                </p>
              </div>
              <ul className="space-y-2" aria-label="Rating breakdown">
                {([5, 4, 3, 2, 1] as const).map((n) => {
                  const count = summary.distribution[n];
                  const pct = Math.round((count / summary.total) * 100);
                  return (
                    <li key={n} className="flex items-center gap-3 text-xs text-white/80">
                      <span className="w-10 shrink-0">{n} star</span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/20">
                        <span className="block h-full rounded-full bg-gold-gradient" style={{ width: `${pct}%` }} />
                      </span>
                      <span className="w-8 shrink-0 text-right">{count}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <a href="#write-review" className="btn-gold mt-8">
            <PenLine className="h-4 w-4" /> Write a review
          </a>
        </div>
      </section>

      {/* Reviews */}
      <section className="section">
        <div className="container">
          {hasReviews ? (
            <ul className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {reviews.map((r) => (
                <li key={r.id} className="card flex flex-col p-6">
                  <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-navy-900 font-display text-lg text-gold-300">
                      {r.name.charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-navy-900">{r.name}</p>
                      {r.location ? <p className="truncate text-xs text-slate-500">{r.location}</p> : null}
                    </div>
                  </div>
                  <div className="mt-4">
                    <Stars rating={r.rating} size="sm" />
                  </div>
                  <p className="mt-3 flex-1 whitespace-pre-line text-sm leading-relaxed text-slate-600">{r.text}</p>
                  {r.note ? <span className="badge mt-5 self-start bg-navy-50 text-navy-700">{r.note}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <div className="card mx-auto max-w-xl px-6 py-14 text-center">
              <MessageSquareQuote className="mx-auto h-10 w-10 text-gold-500" />
              <h2 className="mt-4 font-display text-2xl">Be the first to share your experience</h2>
              <p className="mt-2 text-sm text-slate-600">
                Reviews will appear here after our team approves them.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Write a review */}
      <section className="section bg-mist pt-0" id="write-review">
        <div className="container max-w-2xl pt-16">
          <div className="card p-6 sm:p-10">
            <h2 className="font-display text-2xl">Write a review</h2>
            <p className="mt-2 text-sm text-slate-600">
              Worked with us? Tell others about your experience.
            </p>
            <div className="mt-6">
              <ReviewForm />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}