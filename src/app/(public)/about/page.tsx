
import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  Eye,
  HeartHandshake,
  KeyRound,
  MapPin,
  Phone,
  Scale,
  ShieldCheck,
  Users,
  Target,
  Lightbulb,
  ClipboardCheck,
  Search,
  FileCheck,
  Handshake,
  Headset,
  Home,
  BriefcaseBusiness,
} from 'lucide-react';
import SafeImage from '@/components/ui/SafeImage';
import { formatPhone } from '@/lib/format';
import { CLIENTS, SITE, fullAddress, mapsLink, yearsInBusiness } from '@/lib/site-config';

export const metadata: Metadata = {
  title: 'About Us',
  description: `${SITE.name} is a property company based in ${SITE.contact.address.city}, serving buyers, sellers and investors since ${SITE.founded}.`,
  alternates: { canonical: '/about' },
};

const OFFER = [
  {
    icon: KeyRound,
    title: 'Buy property',
    text: 'Explore residential, commercial and industrial property opportunities.',
    href: '/buy',
    cta: 'Browse properties',
  },
  {
    icon: Building2,
    title: 'Sell property',
    text: 'List your property and let our team handle genuine enquiries.',
    href: '/sell',
    cta: 'Sell with us',
  },
  {
    icon: Users,
    title: 'Joint ventures',
    text: 'Explore land and project partnership opportunities with our team.',
    href: '/joint-venture',
    cta: 'Explore joint ventures',
  },
];

const VALUES = [
  {
    icon: ShieldCheck,
    title: 'Trust',
    text: 'We list properties only after management review and approval.',
  },
  {
    icon: Eye,
    title: 'Transparency',
    text: 'Clear property information and straightforward communication.',
  },
  {
    icon: Scale,
    title: 'Privacy',
    text: 'Owner contact details are handled privately by our team.',
  },
  {
    icon: HeartHandshake,
    title: 'Customer care',
    text: 'We guide customers throughout their property journey.',
  },
];

const EXPERTISE = [
  {
    icon: Home,
    title: 'Residential properties',
    text: 'Explore homes, apartments, villas and residential land opportunities.',
  },
  {
    icon: BriefcaseBusiness,
    title: 'Commercial properties',
    text: 'Discover commercial spaces and business property opportunities.',
  },
  {
    icon: Building2,
    title: 'Industrial properties',
    text: 'Explore industrial land and property opportunities for businesses.',
  },
];

const REASONS = [
  {
    icon: Users,
    title: 'Experienced guidance',
    text: 'Benefit from our experience in property-related services since 2008.',
  },
  {
    icon: ShieldCheck,
    title: 'Management review',
    text: 'Property listings are reviewed by our management team before publication.',
  },
  {
    icon: Search,
    title: 'Property discovery',
    text: 'Explore property opportunities across our service locations.',
  },
  {
    icon: Headset,
    title: 'Personal assistance',
    text: 'Our team helps with enquiries, property details and site-visit coordination.',
  },
];

const PROCESS = [
  {
    icon: ClipboardCheck,
    number: '01',
    title: 'Understand your needs',
    text: 'Tell us about your property requirements and preferences.',
  },
  {
    icon: Search,
    number: '02',
    title: 'Explore opportunities',
    text: 'Our team helps identify suitable property options.',
  },
  {
    icon: FileCheck,
    number: '03',
    title: 'Review property details',
    text: 'Understand the available property information and discuss your questions.',
  },
  {
    icon: Handshake,
    number: '04',
    title: 'Move forward',
    text: 'Coordinate the next steps and arrange a property visit where appropriate.',
  },
];

const STATES = [
  'Tamil Nadu',
  'Kerala',
  'Karnataka',
  'Telangana',
  'Maharashtra',
];

export default function AboutPage() {
  const years = yearsInBusiness();

  return (
    <>
      {/* 1. Hero */}
      <section className="relative overflow-hidden bg-navy-gradient py-16 text-white sm:py-24">
        <div
          className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-gold-500/15"
          aria-hidden="true"
        />

        <div className="container relative">
          <nav aria-label="Breadcrumb" className="text-xs text-white/70">
            <Link href="/" className="hover:text-white">Home</Link>
            {' / '}
            <span className="text-white">About Us</span>
          </nav>

          <h1 className="mt-4 max-w-3xl font-display text-4xl !text-white sm:text-5xl">
            About {SITE.name}
          </h1>

          <p className="mt-4 max-w-2xl text-white/80">
            Property advisors based in {SITE.contact.address.city}, helping people
            buy, sell and invest with confidence since {SITE.founded}.
          </p>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/buy" className="btn-primary">
              Explore properties <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/contact"
              className="inline-flex items-center rounded-xl border border-white/40 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white hover:text-navy-900"
            >
              Contact our team
            </Link>
          </div>
        </div>
      </section>

      {/* 2. Story and founder */}
      <section className="section">
        <div className="container grid items-center gap-12 lg:grid-cols-[380px_1fr]">
          <div className="relative mx-auto aspect-[4/5] w-full max-w-sm overflow-hidden rounded-3xl bg-navy-gradient shadow-premium">
            <SafeImage
              src={SITE.ceo.photo}
              alt={`${SITE.ceo.name}, ${SITE.ceo.title}`}
              fill
              sizes="(min-width: 1024px) 380px, 90vw"
              className="object-cover"
              fallback={
                <div className="flex h-full w-full items-center justify-center font-display text-8xl text-gold-300">
                  {SITE.ceo.name.charAt(0)}
                </div>
              }
            />

            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-navy-950/95 to-transparent p-6 pt-16">
              <p className="font-display text-2xl text-white">
                {SITE.ceo.name}
              </p>
              <p className="mt-1 text-xs font-medium text-gold-200">
                {SITE.ceo.title}
              </p>
            </div>
          </div>

          <div>
            <p className="section-eyebrow">Our story</p>
            <h2 className="section-title mt-2">
              {years}+ years of helping people find the right property
            </h2>
            <div className="gold-rule" />

            <p className="mt-6 leading-relaxed text-slate-600">
              {SITE.name} was founded in {SITE.founded} by {SITE.ceo.name},
              our Chief Executive and Founder. What began as a local property
              business in {SITE.contact.address.city} has grown into a team
              serving clients across Tamil Nadu, Kerala, Karnataka, Telangana
              and Maharashtra.
            </p>

            <p className="mt-4 leading-relaxed text-slate-600">
              We work with residential, commercial and industrial properties.
              Our field team collects property details, and nothing is shown
              on this website until management has reviewed and approved it.
              That is how we keep our listings dependable for buyers and our
              owners&apos; details private.
            </p>

            <dl className="mt-8 grid grid-cols-3 gap-4">
              {[
                { v: `${years}+`, l: 'Years in business' },
                { v: '5', l: 'States served' },
                { v: '3', l: 'Property types' },
              ].map((s) => (
                <div key={s.l} className="card px-3 py-5 text-center">
                  <dd className="font-display text-3xl font-semibold text-navy-900">
                    {s.v}
                  </dd>
                  <dt className="mt-1 text-xs font-semibold text-slate-500">
                    {s.l}
                  </dt>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {/* 3. Mission and vision */}
      <section className="section bg-mist">
        <div className="container">
          <div className="mx-auto max-w-2xl text-center">
            <p className="section-eyebrow">Our purpose</p>
            <h2 className="section-title mt-2">
              What drives Prime Estates
            </h2>
            <div className="gold-rule mx-auto" />
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-2">
            <div className="card p-8 sm:p-10">
              <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-navy-900">
                <Target className="h-7 w-7 text-gold-300" />
              </span>
              <h3 className="mt-5 font-display text-2xl text-navy-900">
                Our Mission
              </h3>
              <p className="mt-4 leading-relaxed text-slate-600">
                To help buyers, sellers and property owners navigate real
                estate opportunities through clear information, responsible
                guidance and customer-focused service.
              </p>
            </div>

            <div className="card p-8 sm:p-10">
              <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-navy-900">
                <Lightbulb className="h-7 w-7 text-gold-300" />
              </span>
              <h3 className="mt-5 font-display text-2xl text-navy-900">
                Our Vision
              </h3>
              <p className="mt-4 leading-relaxed text-slate-600">
                To build lasting relationships and become a trusted name
                for property-related services across the regions we serve.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Services */}
      <section className="section">
        <div className="container">
          <p className="section-eyebrow">What we do</p>
          <h2 className="section-title mt-2">How we can help you</h2>
          <div className="gold-rule" />

          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {OFFER.map(({ icon: Icon, title, text, href, cta }) => (
              <Link
                key={title}
                href={href}
                className="card card-hover group p-7"
              >
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-navy-900">
                  <Icon className="h-6 w-6 text-gold-300" />
                </span>

                <h3 className="mt-5 font-display text-xl">{title}</h3>
                <p className="mt-2 text-sm text-slate-600">{text}</p>

                <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-navy-800">
                  {cta}
                  <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* 5. Property expertise */}
      <section className="section bg-mist">
        <div className="container">
          <div className="text-center">
            <p className="section-eyebrow">Our expertise</p>
            <h2 className="section-title mt-2">
              Property opportunities we work with
            </h2>
            <div className="gold-rule mx-auto" />
            <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
              Explore different property categories and discuss your
              requirements with our team.
            </p>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {EXPERTISE.map(({ icon: Icon, title, text }) => (
              <div key={title} className="card p-7 transition hover:-translate-y-1">
                <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-navy-900">
                  <Icon className="h-7 w-7 text-gold-300" />
                </span>
                <h3 className="mt-5 font-display text-xl text-navy-900">
                  {title}
                </h3>
                <p className="mt-3 text-sm leading-relaxed text-slate-600">
                  {text}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6. Why choose us */}
      <section className="section">
        <div className="container">
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <div>
              <p className="section-eyebrow">Why Prime Estates</p>
              <h2 className="section-title mt-2">
                A property journey supported by the right guidance
              </h2>
              <div className="gold-rule" />

              <p className="mt-6 leading-relaxed text-slate-600">
                Finding or selling a property involves important decisions.
                We aim to make the process easier through organised property
                information, responsive communication and personal assistance.
              </p>

              <Link href="/contact" className="btn-primary mt-7">
                Talk to our team <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              {REASONS.map(({ icon: Icon, title, text }) => (
                <div key={title} className="rounded-2xl border border-slate-200 p-6">
                  <Icon className="h-7 w-7 text-gold-600" />
                  <h3 className="mt-4 font-display text-lg text-navy-900">
                    {title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    {text}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 7. Values */}
      <section className="section bg-mist">
        <div className="container">
          <div className="text-center">
            <p className="section-eyebrow">Our values</p>
            <h2 className="section-title mt-2">What we stand for</h2>
            <div className="gold-rule mx-auto" />
          </div>

          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {VALUES.map(({ icon: Icon, title, text }) => (
              <div key={title} className="card p-6">
                <Icon className="h-7 w-7 text-gold-600" />
                <h3 className="mt-4 font-display text-lg">{title}</h3>
                <p className="mt-2 text-sm text-slate-600">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 8. Working process */}
      <section className="section">
        <div className="container">
          <div className="text-center">
            <p className="section-eyebrow">How it works</p>
            <h2 className="section-title mt-2">
              Our approach to property assistance
            </h2>
            <div className="gold-rule mx-auto" />
          </div>

          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {PROCESS.map(({ icon: Icon, number, title, text }) => (
              <div key={number} className="relative rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="font-display text-3xl font-bold text-gold-500">
                    {number}
                  </span>
                  <Icon className="h-7 w-7 text-navy-800" />
                </div>
                <h3 className="mt-6 font-display text-lg text-navy-900">
                  {title}
                </h3>
                <p className="mt-3 text-sm leading-relaxed text-slate-600">
                  {text}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 9. Service areas */}
      <section className="section bg-navy-gradient text-white">
        <div className="container">
          <p className="section-eyebrow !text-gold-300">Where we work</p>
          <h2 className="section-title mt-2 !text-white">
            Properties across five states
          </h2>
          <div className="gold-rule" />

          <p className="mt-5 max-w-2xl text-sm leading-relaxed text-white/75">
            Our service areas include locations across the following states.
            Explore available property listings in each region.
          </p>

          <ul className="mt-8 flex flex-wrap gap-3">
            {STATES.map((state) => (
              <li key={state}>
                <Link
                  href={`/buy?state=${encodeURIComponent(state)}`}
                  className="glass inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-white hover:text-navy-900"
                >
                  <MapPin className="h-4 w-4 text-gold-300" />
                  {state}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 10. Clients */}
      <section className="section">
        <div className="container">
          <div className="text-center">
            <p className="section-eyebrow">Our clients</p>
            <h2 className="section-title mt-2">
              Businesses that work with us
            </h2>
            <div className="gold-rule mx-auto" />
            <p className="mx-auto mt-4 max-w-xl text-sm text-slate-600">
              We value the business relationships we have built over the years.
            </p>
          </div>

          <ul className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {CLIENTS.map((client) => (
              <li
                key={client.name}
                className="card flex h-24 items-center justify-center p-4"
              >
                <div className="relative h-full w-full">
                  <SafeImage
                    src={client.logo}
                    alt={`${client.name} logo`}
                    fill
                    sizes="160px"
                    className="object-contain"
                    fallback={
                      <div className="flex h-full w-full items-center justify-center text-center text-sm font-bold text-navy-700">
                        {client.name}
                      </div>
                    }
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 11. Contact CTA */}
      <section className="section bg-mist">
        <div className="container">
          <div className="relative overflow-hidden rounded-3xl bg-navy-gradient px-7 py-12 text-center text-white shadow-premium sm:px-12 sm:py-16">
            <div
              className="absolute -right-20 -top-28 h-72 w-72 rounded-full bg-gold-400/10"
              aria-hidden="true"
            />

            <div className="relative">
              <p className="section-eyebrow !text-gold-300">
                Let's connect
              </p>

              <h2 className="mx-auto mt-3 max-w-2xl font-display text-3xl !text-white sm:text-4xl">
                Looking for the right property opportunity?
              </h2>

              <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-white/75">
                Whether you are planning to buy, sell or explore a joint
                venture, our team is ready to understand your requirements.
              </p>

              <div className="mt-8 flex flex-wrap justify-center gap-4">
                <Link href="/contact" className="btn-primary">
                  Contact Prime Estates
                  <ArrowRight className="h-4 w-4" />
                </Link>

                <Link
                  href="/buy"
                  className="inline-flex items-center rounded-xl border border-white/40 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white hover:text-navy-900"
                >
                  Browse properties
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 12. Office visit */}
      <section className="section">
        <div className="container">
          <div className="card flex flex-col items-start justify-between gap-6 p-8 sm:flex-row sm:items-center sm:p-10">
            <div>
              <p className="section-eyebrow">Find us</p>
              <h2 className="mt-2 font-display text-2xl">
                Visit our office
              </h2>

              <p className="mt-3 flex items-start gap-2 text-sm text-slate-600">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gold-600" />
                {fullAddress()}
              </p>

              <p className="mt-3 text-sm text-slate-500">
                {SITE.contact.hours}
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <a
                href={mapsLink()}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-outline"
              >
                Get directions
              </a>

              <a
                href={`tel:+91${SITE.contact.phones[0]}`}
                className="btn-primary"
              >
                <Phone className="h-4 w-4" />
                {formatPhone(SITE.contact.phones[0])}
              </a>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
