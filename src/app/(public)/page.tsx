
import type { Metadata } from 'next';
import FeaturedProperties from '@/components/home/FeaturedProperties';
import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Building2,
  Factory,
  Home as HomeIcon,
  MapPin,
  MessageCircle,
  Phone,
  ShieldCheck,
  Landmark,
  TrendingUp,
  ClipboardCheck,
  FileCheck2,
  BriefcaseBusiness,
  CircleHelp,
  Handshake,
  KeyRound,
  CheckCircle2,
} from 'lucide-react';

import HeroSlider from '@/components/home/HeroSlider';
import SearchPanel from '@/components/home/SearchPanel';
import ExtraServiceBanner from '@/components/home/ExtraServiceBanner';
import ReviewsSection from '@/components/home/ReviewsSection';
import SafeImage from '@/components/ui/SafeImage';
import { getHomeData } from '@/lib/public-queries';
import { formatPhone } from '@/lib/format';
import { CLIENTS, SITE, yearsInBusiness } from '@/lib/site-config';
import type { PublicBanner } from '@/types';

export const revalidate = 60;

export const metadata: Metadata = {
  alternates: { canonical: '/' },
};

const DEFAULT_SLIDE: PublicBanner = {
  id: 'default',
  imageUrl: '/assets/banners/hero-default.jpg',
  headline: 'Find a place to call your own',
  subheadline:
    'Explore residential, commercial and industrial properties with Prime Estates.',
  buttonText: 'Browse Properties',
  link: '/buy',
};

const CATEGORY_CARDS = [
  {
    key: 'RESIDENTIAL',
    title: 'Residential',
    text: 'Apartments, independent houses, villas, plots and farmhouses.',
    icon: HomeIcon,
    tone: 'from-navy-900 to-navy-600',
  },
  {
    key: 'COMMERCIAL',
    title: 'Commercial',
    text: 'Offices, shops, showrooms, commercial buildings and land.',
    icon: Building2,
    tone: 'from-teal-600 to-navy-800',
  },
  {
    key: 'INDUSTRIAL',
    title: 'Industrial',
    text: 'Industrial land, factories, sheds, warehouses and units.',
    icon: Factory,
    tone: 'from-gold-700 to-navy-900',
  },
];

const WHY = [
  {
    icon: BadgeCheck,
    title: 'Every listing is reviewed',
    text: 'Our management team reviews property listings before they are published.',
  },
  {
    icon: ShieldCheck,
    title: 'Your privacy matters',
    text: 'Owner contact details are kept private and handled by our team.',
  },
  {
    icon: MapPin,
    title: 'Five states, one team',
    text: 'Our selected service regions include Tamil Nadu, Kerala, Telangana, Madhya Pradesh and Maharashtra.',
  },
  {
    icon: Phone,
    title: 'Real people to talk to',
    text: 'Contact our team for property enquiries and site-visit assistance.',
  },
];

const LOCATIONS = [
  {
    name: 'Tamil Nadu',
    description: 'Explore residential, commercial and land opportunities.',
    icon: MapPin,
  },
  {
    name: 'Kerala',
    description: 'Discover homes, plots and property opportunities.',
    icon: HomeIcon,
  },
  {
    name: 'Telangana',
    description: 'Explore residential and commercial properties.',
    icon: Building2,
  },
  {
    name: 'Madhya Pradesh',
    description: 'Discover property options across the state.',
    icon: Landmark,
  },
  {
    name: 'Maharashtra',
    description: 'Explore property opportunities in key locations.',
    icon: MapPin,
  },
];

const SERVICES = [
  {
    icon: HomeIcon,
    title: 'Residential Properties',
    text: 'Explore apartments, villas, independent houses and residential plots.',
  },
  {
    icon: Building2,
    title: 'Commercial Properties',
    text: 'Find offices, shops, showrooms and commercial spaces.',
  },
  {
    icon: Factory,
    title: 'Industrial Properties',
    text: 'Explore industrial land, warehouses, factories and sheds.',
  },
  {
    icon: Handshake,
    title: 'Property Selling Assistance',
    text: 'Connect with our team when you want to list and sell your property.',
  },
];

const BUYING_STEPS = [
  {
    number: '01',
    icon: SearchIcon,
    title: 'Explore properties',
    text: 'Browse available properties and shortlist the options that interest you.',
  },
  {
    number: '02',
    icon: MessageCircle,
    title: 'Send an enquiry',
    text: 'Contact Prime Estates with your requirements and preferred location.',
  },
  {
    number: '03',
    icon: ClipboardCheck,
    title: 'Discuss and review',
    text: 'Discuss the property details and ask questions before making a decision.',
  },
  {
    number: '04',
    icon: KeyRound,
    title: 'Plan your next step',
    text: 'Coordinate a site visit and proceed with your decision after suitable checks.',
  },
];

const FAQS = [
  {
    question: 'What types of properties can I find?',
    answer:
      'You can explore residential, commercial and industrial property listings, depending on current availability.',
  },
  {
    question: 'How can I enquire about a property?',
    answer:
      'Open a property listing and use its enquiry option, or contact Prime Estates through the Contact page.',
  },
  {
    question: 'Can I list my property for sale?',
    answer:
      'Yes. Use the Sell page to submit your property details for the team to review.',
  },
  {
    question: 'Can I request a property site visit?',
    answer:
      'Contact our team with the property you are interested in so that site-visit arrangements can be discussed.',
  },
  {
    question: 'Which states does Prime Estates cover?',
    answer:
      'The selected regions for this website are Tamil Nadu, Kerala, Telangana, Madhya Pradesh and Maharashtra.',
  },
  {
    question: 'Are property documents checked?',
    answer:
      'Listings are reviewed by the management team before publication. Buyers should independently verify legal documents with qualified professionals before completing a transaction.',
  },
];

function SearchIcon({ className }: { className?: string }) {
  return <MapPin className={className} />;
}

/** Reusable image panel with a fallback if the image is not available. */
function SectionPhoto({
  src,
  alt,
  className = '',
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  return (
    <div className={`relative overflow-hidden rounded-3xl bg-slate-100 ${className}`}>
      <SafeImage
        src={src}
        alt={alt}
        fill
        sizes="(min-width: 1024px) 50vw, 100vw"
        className="object-cover transition duration-700 hover:scale-105"
        fallback={
          <div className="flex h-full min-h-48 items-center justify-center bg-gradient-to-br from-navy-900 to-navy-700 p-6 text-center text-sm font-medium text-white/80">
            Prime Estates
          </div>
        }
      />
    </div>
  );
}

/** Scrolling strip of client logos. */
function ClientsMarquee() {
  const row = (key: number) => (
    <ul
      key={key}
      className="flex shrink-0 items-center gap-14 pr-14"
      aria-hidden={key > 0 ? true : undefined}
    >
      {CLIENTS.map((c) => (
        <li
          key={c.name}
          className="relative h-14 w-36 shrink-0 opacity-70 grayscale transition duration-300 hover:opacity-100 hover:grayscale-0"
        >
          <SafeImage
            src={c.logo}
            alt={key === 0 ? `${c.name} logo` : ''}
            fill
            sizes="144px"
            className="object-contain"
            fallback={
              <div className="flex h-full w-full items-center justify-center text-center text-sm font-bold text-navy-700">
                {c.name}
              </div>
            }
          />
        </li>
      ))}
    </ul>
  );

  return (
    <div className="marquee-pause overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_10%,black_90%,transparent)]">
      <div className="flex w-max animate-marquee">
        {[0, 1, 2, 3].map(row)}
      </div>
    </div>
  );
}

export default async function HomePage() {
  const data = await getHomeData();
  const slides = data.banners.length > 0 ? data.banners : [DEFAULT_SLIDE];

  const stats = [
    {
      value: `${yearsInBusiness()}+`,
      label: 'Years of experience',
      hint: `Serving clients since ${SITE.founded}`,
    },
    ...(data.stats.available > 0
      ? [
          {
            value: data.stats.available.toLocaleString('en-IN'),
            label: 'Properties available',
            hint: 'Approved by our team',
          },
        ]
      : []),
    ...(data.stats.sold > 0
      ? [
          {
            value: data.stats.sold.toLocaleString('en-IN'),
            label: 'Properties sold',
            hint: 'Successfully closed',
          },
        ]
      : []),
    {
      value: '5',
      label: 'States covered',
      hint: 'Selected service regions',
    },
  ];

  const phone = SITE.contact.phones[0];

  return (
    <>
      {/* 1. HERO + SEARCH */}
      <section className="relative">
        <HeroSlider slides={slides} />
        <div className="relative z-20 -mt-20 pb-4 sm:-mt-24">
          <div className="container">
            <SearchPanel />
          </div>
        </div>
      </section>

      {/* 2. STATS */}
      <section className="pb-4 pt-12">
        <div className="container">
          <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {stats.map((s) => (
              <div key={s.label} className="card px-5 py-6 text-center">
                <dt className="sr-only">{s.label}</dt>
                <dd>
                  <p className="font-display text-4xl font-semibold text-navy-900">
                    {s.value}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-navy-700">
                    {s.label}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">{s.hint}</p>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* 3. PROPERTY CATEGORIES */}
      <section className="section">
        <div className="container">
          <p className="section-eyebrow">Browse by type</p>
          <h2 className="section-title mt-2">
            Find the right kind of property
          </h2>
          <div className="gold-rule" />

          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {CATEGORY_CARDS.map(({ key, title, text, icon: Icon, tone }) => (
              <Link
                key={key}
                href={`/buy?category=${key}`}
                className={`group relative overflow-hidden rounded-3xl bg-gradient-to-br ${tone} p-8 text-white shadow-card transition duration-300 hover:-translate-y-1 hover:shadow-premium`}
              >
                <div
                  className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10"
                  aria-hidden="true"
                />
                <div className="relative">
                  <span className="glass inline-flex h-14 w-14 items-center justify-center rounded-2xl">
                    <Icon className="h-7 w-7 text-gold-300" />
                  </span>
                  <h3 className="mt-6 font-display text-2xl text-white">
                    {title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/80">
                    {text}
                  </p>
                  <span className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-gold-200">
                    Explore {title.toLowerCase()}
                    <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* 4. FEATURED PROPERTIES */}
      <FeaturedProperties properties={data.featured} />

      {/* 5. FEATURED LOCATIONS */}
      <section className="section bg-cream">
        <div className="container">
          <div className="mx-auto max-w-2xl text-center">
            <p className="section-eyebrow">Explore locations</p>
            <h2 className="section-title mt-2">
              Find property in your preferred region
            </h2>
            <div className="gold-rule mx-auto" />
            <p className="mt-5 leading-relaxed text-slate-600">
              Explore property opportunities across our selected service
              regions. Contact our team to discuss your preferred location.
            </p>
          </div>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {LOCATIONS.map((location) => {
              const Icon = location.icon;

              return (
                <Link
                  key={location.name}
                  href="/buy"
                  className="group flex items-start gap-4 rounded-2xl border border-slate-200 bg-white p-6 transition hover:-translate-y-1 hover:border-gold-400 hover:shadow-card"
                >
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-gold-300">
                    <Icon className="h-6 w-6" />
                  </span>
                  <span className="flex-1">
                    <span className="block font-display text-xl text-navy-900">
                      {location.name}
                    </span>
                    <span className="mt-2 block text-sm leading-relaxed text-slate-500">
                      {location.description}
                    </span>
                    <span className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-gold-700">
                      Explore properties
                      <ArrowUpRight className="h-4 w-4 transition group-hover:translate-x-1" />
                    </span>
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* 6. OUR SERVICES */}
      <section className="section">
        <div className="container grid items-center gap-12 lg:grid-cols-2">
          <SectionPhoto
            src="/images/home/real-estate-services.jpg"
            alt="Real estate consultant discussing property services with clients"
            className="min-h-[320px] aspect-[5/4]"
          />

          <div>
            <p className="section-eyebrow">What we do</p>
            <h2 className="section-title mt-2">
              Real estate services for every requirement
            </h2>
            <div className="gold-rule" />
            <p className="mt-5 leading-relaxed text-slate-600">
              Whether you are searching for a home, a commercial space or
              industrial property, Prime Estates helps you explore your
              options and connect with our team.
            </p>

            <div className="mt-8 grid gap-5 sm:grid-cols-2">
              {SERVICES.map(({ icon: Icon, title, text }) => (
                <div key={title} className="flex gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold-100 text-gold-700">
                    <Icon className="h-5 w-5" />
                  </span>
                  <div>
                    <h3 className="font-semibold text-navy-900">{title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-slate-500">
                      {text}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <Link href="/contact" className="btn-primary mt-8">
              Discuss your requirement
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* 7. WHY INVEST IN REAL ESTATE */}
      <section className="section bg-navy-gradient text-white">
        <div className="container grid items-center gap-12 lg:grid-cols-2">
          <div>
            <p className="section-eyebrow !text-gold-300">
              Property insights
            </p>
            <h2 className="section-title mt-2 !text-white">
              Explore the possibilities of real estate investment
            </h2>
            <div className="gold-rule" />
            <p className="mt-5 leading-relaxed text-white/75">
              Real estate can serve different purposes, from finding a place
              to live to exploring commercial opportunities. Understand
              your goals, budget, location and long-term plans before
              making a decision.
            </p>

            <div className="mt-8 space-y-5">
              {[
                {
                  title: 'Residential opportunities',
                  text: 'Explore homes and residential plots for personal use or investment.',
                },
                {
                  title: 'Commercial opportunities',
                  text: 'Consider offices, shops and other commercial property options.',
                },
                {
                  title: 'Land opportunities',
                  text: 'Compare location, access, permitted use and development potential.',
                },
              ].map((item) => (
                <div key={item.title} className="flex gap-3">
                  <CheckCircle2 className="mt-1 h-5 w-5 shrink-0 text-gold-300" />
                  <div>
                    <h3 className="font-semibold text-white">
                      {item.title}
                    </h3>
                    <p className="mt-1 text-sm text-white/70">
                      {item.text}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <Link href="/buy" className="btn-gold mt-8">
              Explore properties
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <SectionPhoto
            src="/images/home/property-investment.jpg"
            alt="Modern residential apartment complex"
            className="min-h-[340px] aspect-[5/4]"
          />
        </div>
      </section>

      {/* 8. PROPERTY BUYING GUIDE */}
      <section className="section">
        <div className="container">
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <SectionPhoto
              src="/images/home/property-buying-guide.jpg"
              alt="Family discussing a property with a real estate advisor"
              className="min-h-[320px] aspect-[5/4]"
            />

            <div>
              <p className="section-eyebrow">Your buying journey</p>
              <h2 className="section-title mt-2">
                A simple guide to finding your property
              </h2>
              <div className="gold-rule" />
              <p className="mt-5 leading-relaxed text-slate-600">
                Buying a property is an important decision. Take it one
                step at a time and make sure you understand the details
                before proceeding.
              </p>

              <div className="mt-8 space-y-6">
                {BUYING_STEPS.map((step) => {
                  const Icon = step.icon;

                  return (
                    <div key={step.number} className="flex gap-4">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-gold-300">
                        <Icon className="h-5 w-5" />
                      </span>
                      <div>
                        <p className="text-xs font-bold tracking-widest text-gold-700">
                          STEP {step.number}
                        </p>
                        <h3 className="mt-1 font-display text-lg text-navy-900">
                          {step.title}
                        </h3>
                        <p className="mt-1 text-sm leading-relaxed text-slate-500">
                          {step.text}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 9. PROPERTY VERIFICATION AND TRUST */}
      <section className="section bg-cream">
        <div className="container grid items-center gap-12 lg:grid-cols-2">
          <div>
            <p className="section-eyebrow">Transparency matters</p>
            <h2 className="section-title mt-2">
              Make informed property decisions
            </h2>
            <div className="gold-rule" />
            <p className="mt-5 leading-relaxed text-slate-600">
              Understanding property details is an important part of
              buying. Review the information carefully and seek qualified
              legal advice before completing a transaction.
            </p>

            <div className="mt-8 space-y-4">
              {[
                'Review ownership and title documents.',
                'Check land use, approvals and applicable permissions.',
                'Understand the location, access and property boundaries.',
                'Review the terms and conditions before making payment.',
              ].map((item) => (
                <div key={item} className="flex items-start gap-3">
                  <FileCheck2 className="mt-0.5 h-5 w-5 shrink-0 text-gold-700" />
                  <p className="text-sm leading-relaxed text-slate-600">
                    {item}
                  </p>
                </div>
              ))}
            </div>

            <p className="mt-6 rounded-xl border border-gold-200 bg-white p-4 text-xs leading-relaxed text-slate-500">
              Note: Website listing review is not a substitute for
              independent legal verification or professional advice.
            </p>
          </div>

          <SectionPhoto
            src="/images/home/property-verification.jpg"
            alt="Real estate professional reviewing property documents"
            className="min-h-[320px] aspect-[5/4]"
          />
        </div>
      </section>

      {/* 10. CEO-MANAGED EXTRA SERVICE */}
      {data.extraService && (
        <section className="section pb-0">
          <div className="container">
            <ExtraServiceBanner service={data.extraService} />
          </div>
        </section>
      )}

      {/* 11. FOUNDER + ABOUT */}
      <section className="section">
        <div className="container grid items-center gap-12 lg:grid-cols-2">
          <div className="relative mx-auto aspect-[4/5] w-full max-w-sm overflow-hidden rounded-3xl bg-navy-gradient shadow-premium">
            <SafeImage
              src={SITE.ceo.photo}
              alt={`${SITE.ceo.name}, ${SITE.ceo.title}`}
              fill
              sizes="(min-width: 1024px) 384px, 90vw"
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
            <p className="section-eyebrow">About {SITE.name}</p>
            <h2 className="section-title mt-2">
              A trusted name in property since {SITE.founded}
            </h2>
            <div className="gold-rule" />
            <p className="mt-6 leading-relaxed text-slate-600">
              Founded by {SITE.ceo.name}, {SITE.name} has helped families,
              investors and businesses explore property opportunities.
              From our office in {SITE.contact.address.area},{' '}
              {SITE.contact.address.city}, we serve clients across our
              selected regions.
            </p>
            <p className="mt-4 leading-relaxed text-slate-600">
              Every property submitted to this website is reviewed by
              our management team before publication.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/about" className="btn-primary">
                Our story <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/contact" className="btn-outline">
                Contact us
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 12. WHY CHOOSE US */}
      <section className="section bg-navy-gradient text-white">
        <div className="container">
          <p className="section-eyebrow !text-gold-300">Why choose us</p>
          <h2 className="section-title mt-2 !text-white">
            Property buying, done with care
          </h2>
          <div className="gold-rule" />

          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {WHY.map(({ icon: Icon, title, text }) => (
              <div key={title} className="glass rounded-2xl p-6">
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-gold-gradient">
                  <Icon className="h-6 w-6 text-navy-950" />
                </span>
                <h3 className="mt-5 font-display text-lg text-white">
                  {title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-white/75">
                  {text}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

    

      {/* 14. OUR CLIENTS */}
      <section className="section">
        <div className="container text-center">
          <p className="section-eyebrow">Our clients</p>
          <h2 className="section-title mt-2">
            Businesses that work with us
          </h2>
          <div className="gold-rule mx-auto" />
        </div>
        <div className="mt-10">
          <ClientsMarquee />
        </div>
      </section>

      {/* 15. CLIENT REVIEWS */}
      <ReviewsSection reviews={data.reviews} />

      {/* 16. FREQUENTLY ASKED QUESTIONS */}
      <section className="section bg-cream">
        <div className="container">
          <div className="mx-auto max-w-2xl text-center">
            <p className="section-eyebrow">Need some help?</p>
            <h2 className="section-title mt-2">
              Frequently asked questions
            </h2>
            <div className="gold-rule mx-auto" />
            <p className="mt-5 leading-relaxed text-slate-600">
              Find answers to common questions about property enquiries
              and working with Prime Estates.
            </p>
          </div>

          <div className="mx-auto mt-10 max-w-3xl space-y-3">
            {FAQS.map((faq) => (
              <details
                key={faq.question}
                className="group rounded-2xl border border-slate-200 bg-white p-5 open:border-gold-300"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-navy-900">
                  <span className="flex items-center gap-3">
                    <CircleHelp className="h-5 w-5 shrink-0 text-gold-700" />
                    {faq.question}
                  </span>
                  <span className="text-xl text-gold-700 transition group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="mt-4 border-t border-slate-100 pt-4 text-sm leading-relaxed text-slate-600">
                  {faq.answer}
                </p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* 17. FIND YOUR DREAM PROPERTY */}
      <section className="section">
        <div className="container grid items-center gap-10 lg:grid-cols-2">
          <div>
            <p className="section-eyebrow">Your next chapter starts here</p>
            <h2 className="section-title mt-2">
              Find a property that feels like yours
            </h2>
            <div className="gold-rule" />
            <p className="mt-5 leading-relaxed text-slate-600">
              Whether you are looking for a family home, a plot of land
              or a commercial space, start exploring with Prime Estates.
              Tell us what you need and our team will help you take
              the next step.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/buy" className="btn-primary">
                Explore properties
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/contact" className="btn-outline">
                Talk to our team
              </Link>
            </div>
          </div>

          <SectionPhoto
            src="/images/home/dream-property.jpg"
            alt="Beautiful modern family home with landscaped garden"
            className="min-h-[320px] aspect-[5/4]"
          />
        </div>
      </section>

      {/* 18. FINAL CALL TO ACTION */}
      <section className="section pt-0">
        <div className="container">
          <div className="relative overflow-hidden rounded-3xl bg-navy-gradient px-6 py-14 text-center text-white shadow-premium sm:px-12">
            <div
              className="absolute -left-16 -top-16 h-56 w-56 rounded-full bg-gold-500/20"
              aria-hidden="true"
            />
            <div
              className="absolute -bottom-20 -right-10 h-64 w-64 rounded-full bg-teal-500/20"
              aria-hidden="true"
            />

            <div className="relative">
              <h2 className="font-display text-3xl !text-white sm:text-4xl">
                Looking for the right property?
              </h2>
              <p className="mx-auto mt-3 max-w-xl text-white/80">
                Talk to our team today. Let us help you explore your
                property requirements.
              </p>

              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <a href={`tel:+91${phone}`} className="btn-gold">
                  <Phone className="h-4 w-4" />
                  Call {formatPhone(phone)}
                </a>

                <a
                  href={`https://wa.me/${SITE.contact.whatsapp}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-outline-light"
                >
                  <MessageCircle className="h-4 w-4" />
                  WhatsApp us
                </a>

                <Link href="/contact" className="btn-outline-light">
                  Send an enquiry
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
