import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowRight, Building2, CalendarCheck, Factory, FileCheck2, FileSearch, Landmark, MapPinned, Phone, Users,
} from 'lucide-react';
import JointVentureForm from '@/components/forms/JointVentureForm';
import { formatPhone } from '@/lib/format';
import { SITE, yearsInBusiness } from '@/lib/site-config';

export const metadata: Metadata = {
  title: 'Joint Venture',
  description: `Partner with ${SITE.name} on land and property projects. Landowners, developers and businesses can share a joint venture proposal with our team.`,
  alternates: { canonical: '/joint-venture' },
};

const OPPORTUNITIES = [
  {
    icon: Landmark,
    title: 'Landowner joint venture',
    text: 'You own the land. Bring it to us and our team will evaluate it and work with you on the best way to develop or market it. Roles and terms are agreed openly, in writing.',
    tone: 'from-navy-900 to-navy-600',
  },
  {
    icon: Building2,
    title: 'Developer partnership',
    text: 'Developers looking for well-located land, or a local partner for residential and commercial projects, can share their proposal with us.',
    tone: 'from-teal-600 to-navy-800',
  },
  {
    icon: Factory,
    title: 'Commercial & industrial projects',
    text: 'Land and buildings for offices, retail, warehouses and factories. Tell us what you are planning and where.',
    tone: 'from-gold-700 to-navy-900',
  },
];

const HELPFUL = [
  { icon: MapPinned, title: 'Location', text: 'Village or area, district, and nearby landmarks or main roads.' },
  { icon: FileSearch, title: 'Size and shape', text: 'Total extent and how much road frontage the land has.' },
  { icon: FileCheck2, title: 'Ownership papers', text: 'Whether the title documents are clear and available to share.' },
  { icon: Users, title: 'Your goal', text: 'What you would like to build, sell or achieve together.' },
];

const STEPS = [
  'Send your proposal using the form below',
  'Our team reviews the details and calls you',
  'We arrange a meeting and a site visit',
  'If both sides agree, terms are put in writing',
];

export default function JointVenturePage() {
  const phone = SITE.contact.phones[0];

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden bg-navy-gradient py-16 text-white sm:py-24">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-gold-500/15" aria-hidden="true" />
        <div className="absolute -bottom-32 left-1/4 h-72 w-72 rounded-full bg-teal-500/15" aria-hidden="true" />
        <div className="container relative">
          <p className="section-eyebrow !text-gold-300">Joint venture opportunities</p>
          <h1 className="mt-3 max-w-3xl font-display text-4xl !text-white sm:text-5xl">
            Turn land into landmark projects, together
          </h1>
          <p className="mt-4 max-w-2xl text-white/80">
            {SITE.name} has worked in property for more than {yearsInBusiness()} years. If you own land, develop
            projects or plan a commercial or industrial venture, we would like to hear from you.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#jv-form" className="btn-gold">
              Submit your proposal <ArrowRight className="h-4 w-4" />
            </a>
            <a href={`tel:+91${phone}`} className="btn-outline-light">
              <Phone className="h-4 w-4" /> Call {formatPhone(phone)}
            </a>
          </div>
        </div>
      </section>

      {/* Opportunities */}
      <section className="section">
        <div className="container">
          <p className="section-eyebrow">Ways to partner</p>
          <h2 className="section-title mt-2">Who we work with</h2>
          <div className="gold-rule" />
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {OPPORTUNITIES.map(({ icon: Icon, title, text, tone }) => (
              <article key={title} className={`relative overflow-hidden rounded-3xl bg-gradient-to-br ${tone} p-8 text-white shadow-card`}>
                <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10" aria-hidden="true" />
                <div className="relative">
                  <span className="glass inline-flex h-14 w-14 items-center justify-center rounded-2xl">
                    <Icon className="h-7 w-7 text-gold-300" />
                  </span>
                  <h3 className="mt-6 font-display text-xl !text-white">{title}</h3>
                  <p className="mt-3 text-sm leading-relaxed text-white/80">{text}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Helpful details + steps */}
      <section className="section bg-mist">
        <div className="container grid gap-12 lg:grid-cols-2">
          <div>
            <p className="section-eyebrow">Before you apply</p>
            <h2 className="section-title mt-2">Details that help us evaluate</h2>
            <div className="gold-rule" />
            <ul className="mt-8 grid gap-4 sm:grid-cols-2">
              {HELPFUL.map(({ icon: Icon, title, text }) => (
                <li key={title} className="card p-5">
                  <Icon className="h-6 w-6 text-gold-600" />
                  <h3 className="mt-3 font-display text-base">{title}</h3>
                  <p className="mt-1 text-sm text-slate-600">{text}</p>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <p className="section-eyebrow">What happens next</p>
            <h2 className="section-title mt-2">A simple, open process</h2>
            <div className="gold-rule" />
            <ol className="mt-8 space-y-4">
              {STEPS.map((s, i) => (
                <li key={s} className="card flex items-center gap-4 px-5 py-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold-gradient text-sm font-bold text-navy-950">
                    {i + 1}
                  </span>
                  <span className="text-sm font-semibold text-navy-900">{s}</span>
                </li>
              ))}
            </ol>
            <p className="mt-5 flex items-start gap-2 text-xs text-slate-500">
              <CalendarCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-500" />
              Every proposal is reviewed personally by our team. We will call you on the number you share.
            </p>
          </div>
        </div>
      </section>

      {/* Form */}
      <section className="section" id="jv-form">
        <div className="container max-w-4xl">
          <div className="card p-6 sm:p-10">
            <h2 className="font-display text-2xl sm:text-3xl">Share your joint venture proposal</h2>
            <p className="mt-2 text-sm text-slate-600">Fields marked * are required.</p>
            <div className="mt-8">
              <JointVentureForm />
            </div>
          </div>
        </div>
      </section>

      <section className="pb-16 text-center">
        <p className="text-sm text-slate-600">
          Prefer to talk first?{' '}
          <Link href="/contact" className="font-semibold text-navy-800 underline-offset-4 hover:underline">
            Contact our team
          </Link>
        </p>
      </section>
    </>
  );
}