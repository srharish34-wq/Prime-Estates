import type { Metadata } from 'next';
import { Calendar, IdCard, Mail, Phone, ShieldCheck } from 'lucide-react';
import PageHeader from '@/components/worker/PageHeader';
import ChangePasswordForm from '@/components/worker/ChangePasswordForm';
import { formatDate, formatPhone } from '@/lib/format';
import { requireWorker } from '@/lib/worker-session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Profile' };

interface PageProps {
  searchParams: { forcePasswordChange?: string | string[] };
}

export default async function ProfilePage({ searchParams }: PageProps) {
  const user = await requireWorker();
  const flag = Array.isArray(searchParams.forcePasswordChange) ? searchParams.forcePasswordChange[0] : searchParams.forcePasswordChange;
  const forced = user.mustChangePassword || flag === '1';

  const rows = [
    { icon: IdCard, label: 'Worker ID', value: user.workerId || '-' },
    { icon: Phone, label: 'Mobile', value: user.phone ? formatPhone(user.phone) : '-' },
    { icon: Mail, label: 'Email', value: user.email || '-' },
    { icon: Calendar, label: 'Account created', value: formatDate(user.createdAt) },
  ];

  return (
    <>
      <PageHeader title="Profile" subtitle="Your account details and password." />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-6" aria-label="Account details">
          <div className="flex items-center gap-4">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-navy-gradient font-display text-3xl text-gold-300">{user.name.charAt(0).toUpperCase()}</span>
            <div>
              <h2 className="font-display text-2xl">{user.name}</h2>
              <p className="text-sm text-slate-500">Worker</p>
            </div>
          </div>
          <dl className="mt-6 space-y-4">
            {rows.map(({ icon: Icon, label, value }) => (
              <div key={label} className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-navy-50"><Icon className="h-4 w-4 text-navy-600" /></span>
                <div className="min-w-0"><dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</dt><dd className="truncate text-sm font-semibold text-navy-900">{value}</dd></div>
              </div>
            ))}
          </dl>
          <p className="mt-6 flex items-start gap-2 rounded-xl bg-mist px-4 py-3 text-xs text-slate-600">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-500" />
            To change your name, mobile number or email, please ask the CEO.
          </p>
        </section>

        <section className="card p-6" aria-label="Change password">
          <h2 className="font-display text-xl">Change password</h2>
          <p className="mt-1 text-sm text-slate-600">Choose a password that only you know.</p>
          <div className="mt-6"><ChangePasswordForm forced={forced} /></div>
        </section>
      </div>
    </>
  );
}