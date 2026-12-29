import type { Metadata } from 'next';
import { BadgeCheck, Gift, ShieldCheck } from 'lucide-react';
import SignupForm from '@/components/forms/SignupForm';
import { SITE } from '@/lib/site-config';

export const metadata: Metadata = {
  title: 'Create Account',
  robots: { index: false, follow: true },
};

export default function SignupPage() {
  return (
    <section className="bg-mist px-4 py-12 sm:py-20">
      <div className="mx-auto grid max-w-5xl overflow-hidden rounded-3xl bg-white shadow-premium lg:grid-cols-[2fr_3fr]">
        {/* Brand panel */}
        <div className="relative hidden overflow-hidden bg-navy-gradient p-10 text-white lg:block">
          <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-gold-500/15" aria-hidden="true" />
          <div className="absolute -bottom-24 -left-10 h-72 w-72 rounded-full bg-teal-500/15" aria-hidden="true" />
          <div className="relative flex h-full flex-col justify-between">
            <div>
              <p className="text-sm text-white/70">Join</p>
              <p className="mt-1 font-display text-4xl text-gold-300">{SITE.name}</p>
              <p className="mt-6 max-w-xs text-sm leading-relaxed text-white/80">
                Create a free customer account. An account is optional: you can browse properties and send enquiries
                without one.
              </p>
            </div>
            <ul className="space-y-4 text-sm text-white/85">
              <li className="flex items-center gap-3">
                <Gift className="h-5 w-5 text-gold-300" /> Free to join
              </li>
              <li className="flex items-center gap-3">
                <BadgeCheck className="h-5 w-5 text-gold-300" /> Verified listings only
              </li>
              <li className="flex items-center gap-3">
                <ShieldCheck className="h-5 w-5 text-gold-300" /> Your details stay private
              </li>
            </ul>
          </div>
        </div>

        {/* Form */}
        <div className="p-6 sm:p-10">
          <h1 className="font-display text-3xl">Create your account</h1>
          <p className="mt-2 text-sm text-slate-600">
            For customers only. Staff accounts are created by the CEO.
          </p>
          <div className="mt-8">
            <SignupForm />
          </div>
        </div>
      </div>
    </section>
  );
}