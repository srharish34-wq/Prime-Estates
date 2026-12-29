
import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Clock,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  type LucideIcon,
} from 'lucide-react';

import ContactForm from '@/components/forms/ContactForm';
import { formatPhone } from '@/lib/format';
import { SITE, fullAddress, mapsLink } from '@/lib/site-config';
import { getSiteSettings } from '@/lib/images';

export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Contact Us',
  description: `Call, WhatsApp, email or visit ${SITE.name} in ${SITE.contact.address.area}, ${SITE.contact.address.city}.`,
  alternates: { canonical: '/contact' },
};

interface Line {
  text: string;
  href?: string;
  external?: boolean;
}

interface InfoCard {
  icon: LucideIcon;
  label: string;
  lines: Line[];
}

export default async function ContactPage() {
  const { phones, whatsapp, email, hours } = await getSiteSettings();

  const cards: InfoCard[] = [
    {
      icon: Phone,
      label: 'Call us',
      lines: phones.map((p) => ({
        text: formatPhone(p),
        href: `tel:+91${p}`,
      })),
    },
    {
      icon: MessageCircle,
      label: 'WhatsApp',
      lines: [
        {
          text: formatPhone(whatsapp.slice(2)),
          href: `https://wa.me/${whatsapp}`,
          external: true,
        },
      ],
    },
    {
      icon: Mail,
      label: 'Email',
      lines: [{ text: email, href: `mailto:${email}` }],
    },
    {
      icon: MapPin,
      label: 'Visit our office',
      lines: [
        {
          text: fullAddress(),
          href: mapsLink(),
          external: true,
        },
      ],
    },
  ];

  if (hours) {
    cards.push({
      icon: Clock,
      label: 'Business hours',
      lines: [{ text: hours }],
    });
  }

  return (
    <>
      <section className="bg-navy-gradient py-14 text-white sm:py-20">
        <div className="container">
          <nav aria-label="Breadcrumb" className="text-xs text-white/70">
            <Link href="/" className="hover:text-white">
              Home
            </Link>{' '}
            <span aria-hidden="true">/</span>{' '}
            <span className="text-white">Contact Us</span>
          </nav>

          <h1 className="mt-4 font-display text-4xl !text-white sm:text-5xl">
            Contact us
          </h1>

          <p className="mt-3 max-w-2xl text-white/80">
            Questions about a property, selling or a joint venture? Talk to our
            team.
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container grid gap-10 lg:grid-cols-[1fr_460px]">
          {/* Info + map */}
          <div>
            <div className="grid gap-4 sm:grid-cols-2">
              {cards.map(({ icon: Icon, label, lines }) => (
                <div key={label} className="card p-5">
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-navy-900">
                    <Icon className="h-5 w-5 text-gold-300" />
                  </span>

                  <h2 className="mt-4 font-display text-base">{label}</h2>

                  <div className="mt-1 space-y-0.5">
                    {lines.map((l) =>
                      l.href ? (
                        <a
                          key={l.text}
                          href={l.href}
                          {...(l.external
                            ? {
                                target: '_blank',
                                rel: 'noopener noreferrer',
                              }
                            : {})}
                          className="block break-words text-sm text-slate-600 transition hover:text-navy-900"
                        >
                          {l.text}
                        </a>
                      ) : (
                        <p key={l.text} className="text-sm text-slate-600">
                          {l.text}
                        </p>
                      ),
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="card mt-6 overflow-hidden">
              <div className="h-80 w-full bg-mist">
                <iframe
                  title="Prime Estates office location on Google Maps"
                  src={`https://www.google.com/maps?q=${encodeURIComponent(fullAddress())}&z=15&output=embed`}
                  className="h-full w-full border-0"
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  allowFullScreen
                />
              </div>
            </div>
          </div>

          {/* Form */}
          <div>
            <div className="card p-6 sm:p-8 lg:sticky lg:top-24">
              <h2 className="font-display text-2xl">
                Send us a message
              </h2>

              <p className="mt-1 text-sm text-slate-600">
                We usually reply within one working day.
              </p>

              <div className="mt-6">
                <ContactForm />
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
