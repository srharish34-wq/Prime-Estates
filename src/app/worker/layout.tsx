import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import WorkerSidebar from '@/components/layout/WorkerSidebar';
import { requireWorker } from '@/lib/worker-session';
import { countUnreadNotifications } from '@/lib/worker-queries';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { default: 'Worker Portal', template: '%s | Worker Portal' },
  robots: { index: false, follow: false, nocache: true },
};

export default async function WorkerLayout({ children }: { children: ReactNode }) {
  const user = await requireWorker();
  const unread = await countUnreadNotifications(user.id);

  return (
    <div className="min-h-screen bg-mist lg:flex">
      <WorkerSidebar user={{ name: user.name, workerId: user.workerId }} unread={unread} />
      <main id="main" className="min-w-0 flex-1">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">{children}</div>
      </main>
    </div>
  );
}