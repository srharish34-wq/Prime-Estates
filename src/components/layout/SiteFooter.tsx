
import Link from 'next/link';
import {
  Clock,
  Facebook,
  Instagram,
  Linkedin,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Youtube,
  type LucideIcon,
} from 'lucide-react';

import SiteLogo from '@/components/layout/SiteLogo';
import { formatPhone } from '@/lib/format';
import { SITE, fullAddress, mapsLink, yearsInBusiness } from '@/lib/site-config';

interface ContactInfo {
  phones: string[];
  whatsapp: string;
  email: string;
  hours: string;
}

interface Props {
  logoUrl: string;
  contact?: ContactInfo;
}

const QUICK_LINKS = [
  { href: '/buy', label: 'Buy Properties' },
  { href: '/sell', label: 'Sell Your Property' },
  { href: '/joint-venture', label: 'Joint Venture' },
  { href: '/about', label: 'About Us' },
  { href: '/reviews', label: 'Client Reviews' },
  { href: '/contact', label: 'Contact Us' },
];

const PROPERTY_LINKS = [
  { href: '/buy?category=RESIDENTIAL', label: 'Residential' },
  { href: '/buy?category=COMMERCIAL', label: 'Commercial' },
  { href: '/buy?category=INDUSTRIAL', label: 'Industrial' },
  {
    href: '/buy?category=RESIDENTIAL&subtype=RESIDENTIAL_PLOT',
    label: 'Plots and Land',
  },
  { href: '/buy?availability=available', label: 'Available Now' },
];

const STATES = [
  'Tamil Nadu',
  'Kerala',
  'Karnataka',
  'Telangana',
  'Maharashtra',
];

const linkClass =
  'text-sm text-white/75 transition hover:text-gold-300';

export default function SiteFooter({ logoUrl, contact }: Props) {
  const c: ContactInfo = contact ?? {
    phones: [...SITE.contact.phones],
    whatsapp: SITE.contact.whatsapp,
    email: SITE.contact.email,
    hours: SITE.contact.hours,
  };

  const phones = c.phones.length
    ? c.phones
    : [...SITE.contact.phones];

  // Display both configured email addresses.
  const emails = SITE.contact.emails.length
    ? [...SITE.contact.emails]
    : [c.email || SITE.contact.email];

  const whatsapp = (c.whatsapp || SITE.contact.whatsapp).replace(/\D/g, '');
  const wa10 = whatsapp.slice(-10);
  const year = new Date().getFullYear();

  const social: { label: string; url: string; icon: LucideIcon }[] = [
    { label: 'Facebook', url: SITE.social.facebook, icon: Facebook },
    { label: 'Instagram', url: SITE.social.instagram, icon: Instagram },
    { label: 'LinkedIn', url: SITE.social.linkedin, icon: Linkedin },
    { label: 'YouTube', url: SITE.social.youtube, icon: Youtube },
  ].filter((s) => !!s.url);

  return (
    <footer className="bg-navy-gradient text-white/80">
      <div className="container py-14">
        <div className="grid gap-12 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1.3fr]">

          {/* About */}
          <div>
            <SiteLogo logoUrl={logoUrl} variant="light" />

            <p className="mt-5 max-w-sm text-sm leading-relaxed text-white/70">
              {SITE.description}
            </p>

            <p className="mt-4 inline-flex rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-gold-300">
              Serving clients since {SITE.founded} | {yearsInBusiness()}+ years
            </p>

            {social.length > 0 ? (
              <ul className="mt-5 flex gap-3">
                {social.map(({ label, url, icon: Icon }) => (
                  <li key={label}>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={label}
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-gold-500 hover:text-navy-950"
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {/* Quick links */}
          <nav aria-label="Quick links">
            <h2 className="font-display text-lg !text-gold-300">
              Quick links
            </h2>

            <ul className="mt-5 space-y-3">
              {QUICK_LINKS.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className={linkClass}>
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* Properties */}
          <nav aria-label="Property types">
            <h2 className="font-display text-lg !text-gold-300">
              Properties
            </h2>

            <ul className="mt-5 space-y-3">
              {PROPERTY_LINKS.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className={linkClass}>
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* Contact */}
          <div>
            <h2 className="font-display text-lg !text-gold-300">
              Contact us
            </h2>

            <ul className="mt-5 space-y-4 text-sm">

              {/* Address */}
              <li className="flex gap-3">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gold-400" aria-hidden="true" />
                <a
                  href={mapsLink()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="leading-relaxed text-white/75 transition hover:text-gold-300"
                >
                  {fullAddress()}
                </a>
              </li>

              {/* Phone numbers */}
              <li className="flex gap-3">
                <Phone className="mt-0.5 h-4 w-4 shrink-0 text-gold-400" aria-hidden="true" />

                <span className="flex flex-col gap-1">
                  {phones.map((p) => (
                    <a
                      key={p}
                      href={`tel:+91${p}`}
                      className="text-white/75 transition hover:text-gold-300"
                    >
                      {formatPhone(p)}
                    </a>
                  ))}
                </span>
              </li>

              {/* WhatsApp */}
              {wa10.length === 10 ? (
                <li className="flex gap-3">
                  <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-gold-400" aria-hidden="true" />
                  <a
                    href={`https://wa.me/${whatsapp}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-white/75 transition hover:text-gold-300"
                  >
                    WhatsApp {formatPhone(wa10)}
                  </a>
                </li>
              ) : null}

              {/* Both email addresses */}
              <li className="flex gap-3">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-gold-400" aria-hidden="true" />

                <span className="flex flex-col gap-2">
                  {emails.map((email) => (
                    <a
                      key={email}
                      href={`mailto:${email}`}
                      className="break-all text-white/75 transition hover:text-gold-300"
                    >
                      {email}
                    </a>
                  ))}
                </span>
              </li>

              {/* Working hours */}
              {c.hours ? (
                <li className="flex gap-3">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-gold-400" aria-hidden="true" />
                  <span className="text-white/75">{c.hours}</span>
                </li>
              ) : null}

            </ul>
          </div>
        </div>

        {/* States served */}
        <div className="mt-12 border-t border-white/10 pt-8">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold-300">
            Properties across
          </p>

          <ul className="mt-4 flex flex-wrap gap-2">
            {STATES.map((s) => (
              <li key={s}>
                <Link
                  href={`/buy?state=${encodeURIComponent(s)}`}
                  className="inline-flex rounded-full border border-white/20 px-4 py-1.5 text-xs font-semibold text-white/85 transition hover:border-gold-400 hover:bg-gold-500 hover:text-navy-950"
                >
                  {s}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Copyright */}
      <div className="border-t border-white/10 bg-navy-950/40">
        <div className="container flex flex-col items-center justify-between gap-3 py-5 text-xs text-white/60 sm:flex-row">
          <p>
            &copy; {year} {SITE.name}. All rights reserved.
          </p>

          <Link href="/privacy" className="transition hover:text-gold-300">
            Privacy Policy
          </Link>
        </div>
      </div>
    </footer>
  );
}
