import type { Metadata } from 'next';
import { BadgeCheck, ClipboardCheck, EyeOff, PhoneCall, Rocket, ShieldCheck } from 'lucide-react';
import PropertyForm from '@/components/forms/PropertyForm';
import { SITE } from '@/lib/site-config';

export const metadata: Metadata = {
  title: 'Sell Your Property',
  description: `List your residential, commercial or industrial property with ${SITE.name}. Our team verifies every listing before it goes live.`,
  alternates: { canonical: '/sell' },
};

const BENEFITS = [
  { icon: BadgeCheck, title: 'Verified listing', text: 'Our management team reviews your property before it is published.' },
  { icon: EyeOff, title: 'Your number stays private', text: 'Buyers contact Prime Estates, never you directly.' },
  { icon: ShieldCheck, title: 'Serious buyers only', text: 'We screen enquiries and arrange site visits for you.' },
];

const STEPS = [
  { icon: ClipboardCheck, title: 'Submit your details', text: 'Fill in the form below and add clear photos.' },
  { icon: PhoneCall, title: 'We call you', text: 'Our team verifies the details with you by phone.' },
  { icon: Rocket, title: 'Your listing goes live', text: 'After approval and your consent, it appears on the website.' },
];

const FAQ = [
  {
    q: 'What happens after I submit?',
    a: 'Your request is saved as "Pending Review". Our team checks the details, contacts you on the phone number you provide, and publishes the listing only after approval.',
  },
  {
    q: 'Will my phone number be shown to buyers?',
    a: 'No. Your name and phone number are visible only to the Prime Estates management team.',
  },
  {
    q: 'Can I sell a plot, shop, factory or land?',
    a: 'Yes. We list residential, commercial and industrial properties, including plots and land.',
  },
  {
    q: 'What photos should I upload?',
    a: 'Clear, bright photos of the front, inside, surroundings and any road access. More photos help buyers decide faster.',
  },
];

export default function SellPage() {
  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden bg-navy-gradient py-16 text-white sm:py-20">
        <div className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-gold-500/15" aria-hidden="true" />
        <div className="absolute -bottom-32 left-1/3 h-72 w-72 rounded-full bg-teal-500/15" aria-hidden="true" />
        <div className="container relative">
          <p className="section-eyebrow !text-gold-300">Sell with {SITE.name}</p>
          <h1 className="mt-3 max-w-3xl font-display text-4xl !text-white sm:text-5xl">
            Sell your property with a team you can trust
          </h1>
          <p className="mt-4 max-w-2xl text-white/80">
            Share your property details and our team will take it from there. Verified listings, private contact
            details and genuine buyers.
          </p>
          <div className="mt-10 grid gap-4 sm:grid-cols-3">
            {BENEFITS.map(({ icon: Icon, title, text }) => (
              <div key={title} className="glass rounded-2xl p-5">
                <Icon className="h-6 w-6 text-gold-300" />
                <h2 className="mt-3 font-display text-base !text-white">{title}</h2>
                <p className="mt-1 text-sm text-white/75">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="section pb-6">
        <div className="container">
          <p className="section-eyebrow">How it works</p>
          <h2 className="section-title mt-2">Three simple steps</h2>
          <div className="gold-rule" />
          <ol className="mt-10 grid gap-6 md:grid-cols-3">
            {STEPS.map(({ icon: Icon, title, text }, i) => (
              <li key={title} className="card relative p-6">
                <span className="absolute -top-4 left-6 flex h-8 w-8 items-center justify-center rounded-full bg-gold-gradient text-sm font-bold text-navy-950 shadow-card">
                  {i + 1}
                </span>
                <Icon className="mt-2 h-7 w-7 text-navy-700" />
                <h3 className="mt-4 font-display text-lg">{title}</h3>
                <p className="mt-1 text-sm text-slate-600">{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Form */}
      <section className="section" id="sell-form">
        <div className="container max-w-4xl">
          <div className="card p-6 sm:p-10">
            <h2 className="font-display text-2xl sm:text-3xl">Tell us about your property</h2>
            <p className="mt-2 text-sm text-slate-600">
              Fields marked * are required. Your request goes to our management team for review. Nothing is published
              until it is approved.
            </p>
            <div className="mt-8">
              <PropertyForm mode="customer" />
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="section bg-mist pt-0">
        <div className="container max-w-3xl pt-16">
          <h2 className="section-title text-center">Common questions</h2>
          <div className="gold-rule mx-auto" />
          <div className="mt-8 space-y-3">
            {FAQ.map((f) => (
              <details key={f.q} className="card group px-6 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-semibold text-navy-900">
                  {f.q}
                  <span className="text-xl leading-none text-gold-600 transition group-open:rotate-45" aria-hidden="true">+</span>
                </summary>
                <p className="mt-3 text-sm leading-relaxed text-slate-600">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}