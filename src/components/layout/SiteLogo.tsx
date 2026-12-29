import Link from 'next/link';
import SafeImage from '@/components/ui/SafeImage';
import { SITE } from '@/lib/site-config';

interface Props {
  /** From getLogoUrl(): the CEO's uploaded logo (a full web address) or the default file path. */
  logoUrl?: string;
  /** "light" is for dark backgrounds such as the footer. */
  variant?: 'default' | 'light';
  priority?: boolean;
  className?: string;
  /** Set to false when the logo is already inside another link. */
  linked?: boolean;
}

const isRemote = (u: string) => /^https?:\/\//i.test(u);

function Wordmark({ light }: { light: boolean }) {
  return (
    <span className={`font-display text-xl font-semibold leading-none tracking-tight ${light ? 'text-white' : 'text-navy-900'}`}>
      PRIME <span className="text-gold-500">ESTATES</span>
    </span>
  );
}

export default function SiteLogo({ logoUrl, variant = 'default', priority = false, className = '', linked = true }: Props) {
  const light = variant === 'light';
  const custom = !!logoUrl && isRemote(logoUrl);

  // An uploaded logo is used as it is. Otherwise the default file (white version on dark backgrounds).
  const src = custom && logoUrl ? logoUrl : light ? SITE.logo.light : logoUrl || SITE.logo.default;

  const image = (
    <SafeImage
      src={src}
      alt=""
      width={220}
      height={64}
      priority={priority}
      className="h-10 w-auto max-w-[200px] object-contain sm:h-11"
      fallback={<Wordmark light={light && !custom} />}
    />
  );

  // An uploaded logo has no white version, so on a dark background it sits on a white card to stay readable.
  const content = light && custom ? <span className="inline-flex rounded-xl bg-white px-3 py-2">{image}</span> : image;

  if (!linked) return <span className={`inline-flex shrink-0 items-center ${className}`}>{content}</span>;

  return (
    <Link href="/" aria-label={`${SITE.name}, home`} className={`inline-flex shrink-0 items-center ${className}`}>
      {content}
    </Link>
  );
}