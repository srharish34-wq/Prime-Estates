'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import useEmblaCarousel from 'embla-carousel-react';
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { cn } from '@/components/ui/button';
import SafeImage from '@/components/ui/SafeImage';
import { SITE } from '@/lib/site-config';
import type { PublicBanner } from '@/types';

/**
 * The big slider at the top of the home page (up to 25 slides, managed by the CEO).
 * - Moves by itself every few seconds. It stops while the mouse is over it or a button has focus,
 *   when the visitor has "reduce motion" switched on, and when the browser tab is in the background.
 * - There is a pause button, arrow buttons, dots (or a counter when there are many slides) and swipe on phones.
 * - The search panel overlaps the bottom ~96px of this section, so content keeps clear of that area.
 */

const AUTOPLAY_MS = 6500;
const MAX_DOTS = 8;

const isExternal = (href: string) => /^https?:\/\//i.test(href);

interface SlideProps {
  slide: PublicBanner;
  position: number;
  total: number;
  active: boolean;
}

function Slide({ slide, position, total, active }: SlideProps) {
  const hasText = !!(slide.headline || slide.subheadline);
  // A button needs somewhere to go. (The CEO page always gives a link a button text.)
  const showButton = !!(slide.link && slide.buttonText);
  // Only the first slide is the page's main heading. The others use a smaller level.
  const Heading = position === 0 ? 'h1' : 'h2';
  const tab = active ? 0 : -1; // links on slides that are out of view must not be reachable with the keyboard

  return (
    <div
      className="relative min-w-0 flex-[0_0_100%]"
      role="group"
      aria-roledescription="slide"
      aria-label={`${position + 1} of ${total}`}
      aria-hidden={!active || undefined}
    >
      <div className="relative flex min-h-[540px] items-center overflow-hidden sm:min-h-[580px] lg:min-h-[640px]">
        <SafeImage
          src={slide.imageUrl}
          alt={hasText ? '' : `${SITE.name} banner ${position + 1}`}
          fill
          priority={position === 0}
          sizes="100vw"
          className="object-cover"
          fallback={
            <div className="absolute inset-0 bg-navy-gradient" aria-hidden="true">
              <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-gold-500/15" />
              <div className="absolute -bottom-32 left-1/4 h-80 w-80 rounded-full bg-teal-500/15" />
            </div>
          }
        />

        {/* Keeps white text readable on any photo. Image-only banners are left almost untouched. */}
        <div
          aria-hidden="true"
          className={cn(
            'absolute inset-0 bg-gradient-to-r',
            hasText ? 'from-navy-950/85 via-navy-950/55 to-navy-950/10' : 'from-navy-950/20 via-transparent to-transparent',
          )}
        />

        {hasText || showButton ? (
          <div className="container relative z-10 pb-28 pt-16 sm:pb-32 lg:pt-20">
            <div
              className={cn(
                'max-w-2xl transition-all duration-700 ease-out',
                active ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0',
              )}
            >
              {slide.headline ? (
                <Heading className="text-balance font-display text-4xl font-semibold leading-tight !text-white sm:text-5xl lg:text-6xl">
                  {slide.headline}
                </Heading>
              ) : null}
              {slide.subheadline ? (
                <p className="mt-5 max-w-xl text-base leading-relaxed text-white/85 sm:text-lg">{slide.subheadline}</p>
              ) : null}

              {showButton ? (
                <div className="mt-8">
                  {isExternal(slide.link) ? (
                    <a href={slide.link} target="_blank" rel="noopener noreferrer" tabIndex={tab} className="btn-gold">
                      {slide.buttonText}
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ) : (
                    <Link href={slide.link} tabIndex={tab} className="btn-gold">
                      {slide.buttonText}
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default function HeroSlider({ slides }: { slides: PublicBanner[] }) {
  const total = slides.length;
  const many = total > 1;

  const [emblaRef, emblaApi] = useEmblaCarousel({ loop: many, watchDrag: many, duration: 28 });
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [hovering, setHovering] = useState(false);
  const [reduced, setReduced] = useState(false);

  // Respect the visitor's "reduce motion" setting.
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // Keep track of which slide is showing.
  useEffect(() => {
    if (!emblaApi) return;
    const onSelect = () => setIndex(emblaApi.selectedScrollSnap());
    onSelect();
    emblaApi.on('select', onSelect);
    emblaApi.on('reInit', onSelect);
    return () => {
      emblaApi.off('select', onSelect);
      emblaApi.off('reInit', onSelect);
    };
  }, [emblaApi]);

  // Automatic sliding. The timer restarts after every change, so a manual click never causes a double jump.
  useEffect(() => {
    if (!emblaApi || !many || !playing || hovering || reduced) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') emblaApi.scrollNext();
    }, AUTOPLAY_MS);
    return () => window.clearInterval(id);
  }, [emblaApi, many, playing, hovering, reduced, index]);

  const prev = useCallback(() => emblaApi?.scrollPrev(), [emblaApi]);
  const next = useCallback(() => emblaApi?.scrollNext(), [emblaApi]);
  const goTo = useCallback((i: number) => emblaApi?.scrollTo(i), [emblaApi]);

  if (total === 0) return null;

  const autoMoving = playing && !reduced;

  return (
    <section
      className="relative bg-navy-gradient"
      aria-roledescription="carousel"
      aria-label="Featured banners"
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      onFocusCapture={() => setHovering(true)}
      onBlurCapture={() => setHovering(false)}
      onKeyDown={(e) => {
        if (!many) return;
        if (e.key === 'ArrowLeft') prev();
        if (e.key === 'ArrowRight') next();
      }}
    >
      {/* If the first banner has no headline of its own, the page still gets a proper main heading. */}
      {!slides[0].headline ? (
        <h1 className="sr-only">
          {SITE.name}: {SITE.tagline}
        </h1>
      ) : null}

      <div ref={emblaRef} className="overflow-hidden">
        <div className="flex">
          {slides.map((slide, i) => (
            <Slide key={slide.id} slide={slide} position={i} total={total} active={i === index} />
          ))}
        </div>
      </div>

      {many ? (
        <>
          {/* Arrows (phones use swipe) */}
          <button
            type="button"
            onClick={prev}
            aria-label="Previous slide"
            className="absolute left-4 top-[calc(50%-48px)] z-20 hidden h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md transition hover:bg-white hover:text-navy-900 sm:flex"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={next}
            aria-label="Next slide"
            className="absolute right-4 top-[calc(50%-48px)] z-20 hidden h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md transition hover:bg-white hover:text-navy-900 sm:flex"
          >
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>

          {/* Pause, dots or counter. bottom-28 keeps them above the search panel. */}
          <div className="absolute inset-x-0 bottom-28 z-20">
            <div className="container flex items-center gap-4">
              {!reduced ? (
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  aria-label={playing ? 'Pause slideshow' : 'Play slideshow'}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md transition hover:bg-white hover:text-navy-900"
                >
                  {autoMoving ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
                </button>
              ) : null}

              {total <= MAX_DOTS ? (
                <div className="flex items-center gap-2">
                  {slides.map((s, i) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => goTo(i)}
                      aria-label={`Go to slide ${i + 1}`}
                      aria-current={i === index ? 'true' : undefined}
                      className={cn(
                        'h-2.5 rounded-full transition-all duration-300',
                        i === index ? 'w-8 bg-gold-400' : 'w-2.5 bg-white/50 hover:bg-white/80',
                      )}
                    />
                  ))}
                </div>
              ) : (
                <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white backdrop-blur-md">
                  {index + 1} / {total}
                </span>
              )}
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}