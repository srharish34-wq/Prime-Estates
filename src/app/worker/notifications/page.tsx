import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertTriangle, Ban, Bell, CheckCircle2, Info, XCircle, type LucideIcon } from 'lucide-react';
import PageHeader from '@/components/worker/PageHeader';
import MarkAllReadButton from '@/components/worker/MarkAllReadButton';
import { timeAgo } from '@/lib/format';
import { listNotifications } from '@/lib/worker-queries';
import { requireWorker } from '@/lib/worker-session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Notifications' };

const STYLE: Record<string, { icon: LucideIcon; tone: string }> = {
  APPROVED: { icon: CheckCircle2, tone: 'bg-emerald-100 text-emerald-600' },
  REJECTED: { icon: XCircle, tone: 'bg-coral-500/15 text-coral-600' },
  NEEDS_CORRECTION: { icon: AlertTriangle, tone: 'bg-violet-100 text-violet-600' },
  SOLD: { icon: Ban, tone: 'bg-coral-500/15 text-coral-600' },
  GENERAL: { icon: Info, tone: 'bg-navy-50 text-navy-600' },
};

export default async function NotificationsPage() {
  const user = await requireWorker();
  const items = await listNotifications(user.id);
  const unread = items.filter((n) => !n.isRead).length;

  return (
    <>
      <PageHeader title="Notifications" subtitle={unread > 0 ? `${unread} unread` : 'You are all caught up'}>
        {unread > 0 ? <MarkAllReadButton /> : null}
      </PageHeader>

      {items.length === 0 ? (
        <div className="card px-6 py-16 text-center">
          <Bell className="mx-auto h-10 w-10 text-navy-300" />
          <h2 className="mt-4 font-display text-xl">No notifications yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            You will be told here when the CEO approves, rejects or asks for a correction, or when a property is sold.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {items.map((n) => {
            const s = STYLE[n.type] ?? STYLE.GENERAL;
            const Icon = s.icon;
            const body = (
              <div className={`flex items-start gap-4 p-4 ${n.isRead ? '' : 'bg-gold-50/60'}`}>
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${s.tone}`}><Icon className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-navy-900">{n.title}</p>
                    <span className="text-xs text-slate-400">{timeAgo(n.createdAt)}</span>
                  </div>
                  {n.message ? <p className="mt-1 text-sm text-slate-600">{n.message}</p> : null}
                </div>
                {!n.isRead ? <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-coral-500" aria-label="Unread" /> : null}
              </div>
            );
            // Only allow links that stay inside the worker portal.
            const safeLink = n.link.startsWith('/worker') ? n.link : '';
            return (
              <li key={n.id} className="card overflow-hidden">
                {safeLink ? <Link href={safeLink} className="block transition hover:bg-mist/60">{body}</Link> : body}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}