import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { AlertTriangle, Lightbulb } from 'lucide-react';
import PropertyForm from '@/components/forms/PropertyForm';
import PageHeader from '@/components/worker/PageHeader';
import { EDITABLE_STATUSES } from '@/lib/constants';
import { getWorkerProperty } from '@/lib/worker-queries';
import { requireWorker } from '@/lib/worker-session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'New Property' };

interface PageProps {
  searchParams: { edit?: string | string[] };
}

const TIPS = [
  'Use a clear title with the type and area, for example "3 BHK house, Kovaipudur".',
  'Add the cover photo first. It is shown on the website.',
  'Check the owner phone number twice. You cannot view it again after saving.',
  'Not finished? Press Save draft and continue later from the Drafts page.',
];

export default async function NewPropertyPage({ searchParams }: PageProps) {
  const user = await requireWorker();
  const editRaw = Array.isArray(searchParams.edit) ? searchParams.edit[0] : searchParams.edit;

  let initial = null;
  if (editRaw) {
    initial = await getWorkerProperty(user.id, editRaw);
    if (!initial) notFound();
    // Only drafts and "needs correction" records can be changed by the worker.
    if (!EDITABLE_STATUSES.includes(initial.status)) redirect(`/worker/my-uploads/${initial.propertyId}`);
  }

  return (
    <>
      <PageHeader
        title={initial ? `Edit ${initial.propertyId}` : 'New property'}
        subtitle={initial ? 'Update the details and save, or submit for approval.' : 'Fill in the details, add photos and submit for CEO approval.'}
      />

      {initial?.status === 'NEEDS_CORRECTION' && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-violet-300 bg-violet-50 px-5 py-4 text-sm text-violet-900" role="alert">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">The CEO asked for a correction</p>
            <p className="mt-1">{initial.feedback || 'Please review the details and submit again.'}</p>
          </div>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_280px]">
        <div className="card p-6 sm:p-8">
          <PropertyForm key={initial?.propertyId ?? 'new'} mode="worker" initial={initial ?? undefined} />
        </div>

        <aside className="xl:sticky xl:top-6 xl:self-start">
          <div className="card p-5">
            <h2 className="flex items-center gap-2 font-display text-base"><Lightbulb className="h-4 w-4 text-gold-600" /> Quick tips</h2>
            <ul className="mt-3 space-y-3 text-xs leading-relaxed text-slate-600">
              {TIPS.map((t) => (<li key={t} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gold-500" />{t}</li>))}
            </ul>
          </div>
        </aside>
      </div>
    </>
  );
}