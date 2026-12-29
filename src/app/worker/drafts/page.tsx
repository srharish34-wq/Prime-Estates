import type { Metadata } from 'next';
import Link from 'next/link';
import { FileEdit, FilePlus2 } from 'lucide-react';
import PageHeader from '@/components/worker/PageHeader';
import DeleteDraftButton from '@/components/worker/DeleteDraftButton';
import { labelize, timeAgo, uniqueJoin } from '@/lib/format';
import { listDrafts } from '@/lib/worker-queries';
import { requireWorker } from '@/lib/worker-session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Drafts' };

export default async function DraftsPage() {
  const user = await requireWorker();
  const drafts = await listDrafts(user.id);

  return (
    <>
      <PageHeader title="Drafts" subtitle="Unfinished records. Nothing here is sent to the CEO until you submit it.">
        <Link href="/worker/new-property" className="btn-gold"><FilePlus2 className="h-4 w-4" /> New property</Link>
      </PageHeader>

      {drafts.length === 0 ? (
        <div className="card px-6 py-16 text-center">
          <FileEdit className="mx-auto h-10 w-10 text-navy-300" />
          <h2 className="mt-4 font-display text-xl">No drafts</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            When you press "Save draft" on a property, it will wait for you here.
          </p>
          <Link href="/worker/new-property" className="btn-gold mt-6">Start a new property</Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {drafts.map((d) => (
            <li key={d.propertyId} className="card flex flex-wrap items-center gap-4 p-4">
              <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-mist">
                {d.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={d.coverUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[10px] font-semibold text-slate-400">No photo</div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-navy-900">{d.title || 'Untitled draft'}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {d.propertyId} | {labelize(d.category)}
                  {uniqueJoin([d.city, d.district, d.state]) ? ` | ${uniqueJoin([d.city, d.district, d.state])}` : ''}
                </p>
                <p className="mt-1 text-xs text-slate-400">Last saved {timeAgo(d.updatedAt)}</p>
              </div>
              <div className="flex gap-2">
                <Link href={`/worker/new-property?edit=${d.propertyId}`} className="btn-primary btn-sm"><FileEdit className="h-4 w-4" /> Continue</Link>
                <DeleteDraftButton propertyId={d.propertyId} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}