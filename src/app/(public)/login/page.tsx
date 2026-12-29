import type { Metadata } from 'next';
import { Lock, ShieldCheck, UserRound } from 'lucide-react';
import LoginForm from '@/components/forms/LoginForm';
import { safeCallbackUrl } from '@/lib/form-utils';
import { SITE } from '@/lib/site-config';

export const metadata: Metadata = {
  title: 'Log In',
  robots: { index: false, follow: false },
};

interface PageProps {
  searchParams: { callbackUrl?: string | string[] };
}

export default function LoginPage({ searchParams }: PageProps) {
  const raw = Array.isArray(searchParams.callbackUrl) ? searchParams.callbackUrl[0] : searchParams.callbackUrl;
  const callbackUrl = safeCallbackUrl(raw) ?? '';

  return (
    <section className="bg-mist px-4 py-12 sm:py-20">
      <div className="mx-auto grid max-w-5xl overflow-hidden rounded-3xl bg-white shadow-premium lg:grid-cols-2">
        {/* Brand panel */}
        <div className="relative hidden overflow-hidden bg-navy-gradient p-10 text-white lg:block">
          <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-gold-500/15" aria-hidden="true" />
          <div className="absolute -bottom-24 -left-10 h-72 w-72 rounded-full bg-teal-500/15" aria-hidden="true" />
          <div className="relative flex h-full flex-col justify-between">
            <div>
              <p className="text-sm text-white/70">Welcome to</p>
              <p className="mt-1 font-display text-4xl text-gold-300">{SITE.name}</p>
              <p className="mt-6 max-w-xs text-sm leading-relaxed text-white/80">
                Customers, workers and management all sign in here. You will be taken to the right place
                automatically.
              </p>
            </div>
            <ul className="space-y-4 text-sm text-white/85">
              <li className="flex items-center gap-3">
                <UserRound className="h-5 w-5 text-gold-300" /> One sign-in for everyone
              </li>
              <li className="flex items-center gap-3">
                <Lock className="h-5 w-5 text-gold-300" /> Passwords are stored securely
              </li>
              <li className="flex items-center gap-3">
                <ShieldCheck className="h-5 w-5 text-gold-300" /> Your details stay private
              </li>
            </ul>
          </div>
        </div>

        {/* Form */}
        <div className="p-6 sm:p-10">
          <h1 className="font-display text-3xl">Log in</h1>
          <p className="mt-2 text-sm text-slate-600">Enter your details to continue.</p>
          <div className="mt-8">
            <LoginForm callbackUrl={callbackUrl} />
          </div>
          <p className="mt-8 rounded-xl bg-mist px-4 py-3 text-xs leading-relaxed text-slate-600">
            <strong className="text-navy-900">Forgot your password?</strong> Customers can call us on{' '}
            {SITE.contact.phones[0]}. Workers should ask the CEO to reset their access.
          </p>
        </div>
      </div>
    </section>
  );
}