import { ArrowUpRight, ExternalLink, Sparkles } from 'lucide-react';
import SafeImage from '@/components/ui/SafeImage';
import type { PublicExtraService } from '@/types';

/**
 * The ONE extra-service banner. The whole card is a link that opens the CEO's website in a NEW TAB.
 * The title, text, button, link and image all come from /ceo/extra-service.
 * Only a full https address is ever used as a link, so a bad address shows nothing instead of a broken link.
 */

function safeHttps(raw: string): URL | null {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' && u.hostname.includes('.') && !u.username && !u.password ? u : null;
  } catch {
    return null;
  }
}

export default function ExtraServiceBanner({ service }: { service: PublicExtraService }) {
  const target = safeHttps(service.url);
  if (!target) return null;

  const host = target.hostname.replace(/^www\./, '');
  const image = service.imageUrl.startsWith('https://') ? service.imageUrl : '';

  return (
    <a
      href={target.toString()}
      target="_blank"
      rel="noopener noreferrer"
      className="group relative block overflow-hidden rounded-3xl bg-navy-gradient text-white shadow-premium ring-1 ring-gold-500/30 transition duration-300 hover:-translate-y-1 hover:ring-gold-400"
    >
      <div className="grid md:grid-cols-[1.15fr_1fr]">
        <div className="relative z-10 flex flex-col justify-center p-8 sm:p-10 lg:p-12">
          <p className="section-eyebrow !text-gold-300">Another service from us</p>
          <h2 className="mt-3 text-balance font-display text-3xl font-semibold !text-white sm:text-4xl">{service.title}</h2>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-white/80">{service.content}</p>

          <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
            {/* A styled label, not a second link: the whole card is already the link. */}
            <span className="btn-gold transition group-hover:-translate-y-0.5 group-hover:brightness-105">
              {service.buttonText}
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="inline-flex items-center gap-1.5 text-sm text-white/70">
              <ExternalLink className="h-4 w-4" aria-hidden="true" /> {host}
            </span>
          </div>
          <span className="sr-only">(opens {host} in a new tab)</span>
        </div>

        <div className="relative min-h-[220px] md:min-h-full">
          {image ? (
            <SafeImage
              src={image}
              alt=""
              fill
              sizes="(min-width: 768px) 45vw, 100vw"
              className="object-cover transition duration-700 group-hover:scale-105"
              fallback={<ImageFallback />}
            />
          ) : (
            <ImageFallback />
          )}
          {/* Blends the picture into the text side. */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-b from-navy-950/50 to-transparent md:bg-gradient-to-r md:from-navy-950/60"
          />
        </div>
      </div>
    </a>
  );
}

function ImageFallback() {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-navy-700 to-navy-900" aria-hidden="true">
      <div className="absolute -right-10 -top-10 h-48 w-48 rounded-full bg-gold-500/20" />
      <span className="relative flex h-20 w-20 items-center justify-center rounded-3xl bg-gold-gradient shadow-premium">
        <Sparkles className="h-9 w-9 text-navy-950" />
      </span>
    </div>
  );
}