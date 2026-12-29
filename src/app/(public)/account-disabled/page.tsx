import type { Metadata } from 'next';
import { ShieldAlert } from 'lucide-react';
import SignOutButton from '@/components/ui/SignOutButton';
import { SITE } from '@/lib/site-config';

export const metadata: Metadata = { title: 'Account unavailable', robots: { index: false, follow: false } };

export default function AccountDisabledPage() {
  return (
    <section className="bg-mist px-4 py-20">
      <div className="card mx-auto max-w-lg p-10 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-coral-500/10">
          <ShieldAlert className="h-7 w-7 text-coral-600" />
        </span>
        <h1 className="mt-5 font-display text-2xl">This account is not available</h1>
        <p className="mt-3 text-sm text-slate-600">
          Your account has been disabled or removed. If you think this is a mistake, please contact {SITE.name} on{' '}
          {SITE.contact.phones[0]}.
        </p>
        <div className="mt-8"><SignOutButton /></div>
      </div>
    </section>
  );
}