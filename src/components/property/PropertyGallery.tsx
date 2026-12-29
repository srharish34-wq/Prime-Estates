'use client';

import { useCallback, useEffect, useRef, useState, type TouchEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ImageOff, Maximize2, X } from 'lucide-react';
import SoldOutSeal from '@/components/property/SoldOutSeal';
import { cn } from '@/components/ui/button';
import SafeImage from '@/components/ui/SafeImage';

interface Props {
  images: { url: string; isCover: boolean }[];
  title: string;
  isSold: boolean;
}

const SWIPE_PX = 50;

export default function PropertyGallery({ images, title, isSold }: Props) {
  const total = images.length;
  const many = total > 1;

  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);

  const openerRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const thumbsRef = useRef<HTMLUListElement>(null);
  const touchX = useRef<number | null>(null);

  // Stays valid even if the list of photos changes under us.
  const current = Math.min(index, Math.max(0, total - 1));

  const go = useCallback(
    (n: number) => {
      if (total < 2) return;
      setIndex(((n % total) + total) % total); // wraps around at both ends
    },
    [total],
  );

  /* Keep the chosen thumbnail in view. Only the strip scrolls, never the page. */
  useEffect(() => {
    const strip = thumbsRef.current;
    const el = strip?.children[current] as HTMLElement | undefined;
    if (!strip || !el) return;
    strip.scrollTo({ left: el.offsetLeft - strip.clientWidth / 2 + el.clientWidth / 2, behavior: 'smooth' });
  }, [current]);

  /* Full-screen viewer: keys, focus and page scroll */
  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      } else if (e.key === 'ArrowLeft') {
        go(current - 1);
      } else if (e.key === 'ArrowRight') {
        go(current + 1);
      } else if (e.key === 'Tab') {
        // Keep Tab inside the viewer.
        const nodes = dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled])');
        if (!nodes || nodes.length === 0) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
      openerRef.current?.focus(); // back to the photo that opened the viewer
    };
  }, [open, current, go]);

  const onTouchStart = (e: TouchEvent) => {
    touchX.current = e.touches[0]?.clientX ?? null;
  };
  const onTouchEnd = (e: TouchEvent) => {
    const start = touchX.current;
    touchX.current = null;
    if (start === null || !many) return;
    const dx = (e.changedTouches[0]?.clientX ?? start) - start;
    if (Math.abs(dx) > SWIPE_PX) go(dx < 0 ? current + 1 : current - 1);
  };

  function openViewer(e: { currentTarget: HTMLElement }) {
    openerRef.current = e.currentTarget;
    setOpen(true);
  }

  /* ---------- no photos ---------- */
  if (total === 0) {
    return (
      <div className="relative flex aspect-[16/10] w-full flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl bg-mist text-slate-400">
        <ImageOff className="h-10 w-10" aria-hidden="true" />
        <p className="text-sm font-semibold">Photos will be added soon</p>
        {isSold ? <SoldOutSeal size="lg" /> : null}
      </div>
    );
  }

  const shown = images[current];

  return (
    <section aria-label={`Photos of ${title}`} aria-roledescription="carousel">
      {/* Main photo */}
      <div
        className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl bg-mist shadow-card"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onKeyDown={(e) => {
          if (!many) return;
          if (e.key === 'ArrowLeft') go(current - 1);
          if (e.key === 'ArrowRight') go(current + 1);
        }}
      >
        <button
          type="button"
          onClick={openViewer}
          aria-label={`View photo ${current + 1} of ${total} full screen`}
          className="group absolute inset-0 block h-full w-full cursor-zoom-in"
        >
          <SafeImage
            key={shown.url}
            src={shown.url}
            alt={`${title}, photo ${current + 1} of ${total}`}
            fill
            priority
            sizes="(min-width: 1024px) 62vw, 100vw"
            className={cn('object-cover transition duration-500 group-hover:scale-[1.02]', isSold && 'grayscale-[40%]')}
            fallback={
              <div className="absolute inset-0 flex items-center justify-center bg-mist text-slate-400">
                <ImageOff className="h-10 w-10" aria-hidden="true" />
              </div>
            }
          />
        </button>

        {isSold ? <SoldOutSeal size="lg" /> : null}

        <span className="pointer-events-none absolute bottom-3 left-3 z-20 inline-flex items-center gap-1.5 rounded-full bg-navy-950/70 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md">
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" /> Tap to enlarge
        </span>

        {many ? (
          <>
            <button
              type="button"
              onClick={() => go(current - 1)}
              aria-label="Previous photo"
              className="absolute left-3 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-navy-900 shadow-card transition hover:bg-white"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => go(current + 1)}
              aria-label="Next photo"
              className="absolute right-3 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-navy-900 shadow-card transition hover:bg-white"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
            <span
              className="absolute bottom-3 right-3 z-20 rounded-full bg-navy-950/70 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md"
              aria-live="polite"
            >
              {current + 1} / {total}
            </span>
          </>
        ) : null}
      </div>

      {/* Thumbnails */}
      {many ? (
        <ul ref={thumbsRef} className="no-scrollbar relative mt-3 flex gap-2 overflow-x-auto pb-1" aria-label="Choose a photo">
          {images.map((img, i) => (
            <li key={`${img.url}-${i}`} className="shrink-0">
              <button
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Show photo ${i + 1}`}
                aria-current={i === current ? 'true' : undefined}
                className={cn(
                  'relative block aspect-[4/3] w-24 overflow-hidden rounded-xl bg-mist transition sm:w-28',
                  i === current ? 'ring-2 ring-gold-500 ring-offset-2' : 'opacity-70 hover:opacity-100',
                )}
              >
                <SafeImage src={img.url} alt="" fill sizes="112px" className="object-cover" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {/* Full-screen viewer */}
      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-label={`Photos of ${title}`}
              className="fixed inset-0 z-[60] flex flex-col bg-navy-950/95 backdrop-blur-sm"
              onTouchStart={onTouchStart}
              onTouchEnd={onTouchEnd}
            >
              <div className="flex items-center justify-between gap-4 px-4 py-3 text-white sm:px-6">
                <p className="min-w-0 truncate text-sm font-semibold">
                  {title} <span className="ml-2 font-normal text-white/60">{current + 1} / {total}</span>
                </p>
                <button
                  ref={closeRef}
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close photos"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 transition hover:bg-white hover:text-navy-900"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              <div className="relative min-h-0 flex-1">
                <SafeImage
                  key={shown.url}
                  src={shown.url}
                  alt={`${title}, photo ${current + 1} of ${total}`}
                  fill
                  sizes="100vw"
                  className="object-contain"
                  fallback={<div className="flex h-full items-center justify-center text-white/50"><ImageOff className="h-10 w-10" aria-hidden="true" /></div>}
                />
                {many ? (
                  <>
                    <button
                      type="button"
                      onClick={() => go(current - 1)}
                      aria-label="Previous photo"
                      className="absolute left-3 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md transition hover:bg-white hover:text-navy-900 sm:left-6"
                    >
                      <ChevronLeft className="h-6 w-6" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => go(current + 1)}
                      aria-label="Next photo"
                      className="absolute right-3 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md transition hover:bg-white hover:text-navy-900 sm:right-6"
                    >
                      <ChevronRight className="h-6 w-6" aria-hidden="true" />
                    </button>
                  </>
                ) : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </section>
  );
}