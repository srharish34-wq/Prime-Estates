import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, FileEdit, FilePlus2, Lock } from 'lucide-react';
import PageHeader from '@/components/worker/PageHeader';
import StatusBadge from '@/components/worker/StatusBadge';
import { DAILY_TARGET } from '@/lib/constants';
import { labelize, timeAgo, uniqueJoin } from '@/lib/format';
import { getWorkerDashboard } from '@/lib/worker-queries';
import { requireWorker } from '@/lib/worker-session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Dashboard' };

const STATUS_ROWS = [
  { key: 'PENDING', label: 'Pending review', bar: 'bg-gold-400' },
  { key: 'APPROVED', label: 'Approved', bar: 'bg-emerald-500' },
  { key: 'REJECTED', label: 'Rejected', bar: 'bg-coral-500' },
  { key: 'NEEDS_CORRECTION', label: 'Needs correction', bar: 'bg-violet-500' },
] as const;

export default async function WorkerDashboardPage() {
  const user = await requireWorker();
  const d = await getWorkerDashboard(user.id);

  const firstName = user.name.split(' ')[0];
  const pct = Math.min(100, Math.round((d.submittedToday / DAILY_TARGET) * 100));
  const remaining = Math.max(0, DAILY_TARGET - d.submittedToday);
  const today = new Date().toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long',
  });
  const totalSubmitted = STATUS_ROWS.reduce((sum, r) => sum + d.counts[r.key], 0);
  const barBase = Math.max(1, totalSubmitted);

  const stats = [
    { label: 'Daily target', value: DAILY_TARGET, tone: 'text-navy-900' },
    { label: 'Submitted today', value: d.submittedToday, tone: 'text-emerald-600' },
    { label: 'Saved as drafts', value: d.counts.DRAFT, tone: 'text-gold-700' },
    { label: 'Remaining today', value: remaining, tone: 'text-violet-600' },
  ];

  return (
    <>
      <PageHeader title={`Welcome back, ${firstName}`} subtitle={today}>
        <Link href="/worker/new-property" className="btn-gold"><FilePlus2 className="h-4 w-4" /> New property</Link>
        {d.counts.DRAFT > 0 ? (
          <Link href="/worker/drafts" className="btn-outline"><FileEdit className="h-4 w-4" /> Resume drafts ({d.counts.DRAFT})</Link>
        ) : null}
      </PageHeader>

      {d.counts.NEEDS_CORRECTION > 0 && (
        <Link href="/worker/my-uploads?status=NEEDS_CORRECTION" className="mb-6 flex items-center gap-3 rounded-2xl border border-violet-300 bg-violet-50 px-5 py-4 text-sm text-violet-900 transition hover:bg-violet-100">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span className="flex-1">
            <strong>{d.counts.NEEDS_CORRECTION}</strong> {d.counts.NEEDS_CORRECTION === 1 ? 'property needs' : 'properties need'} your correction.
          </span>
          <ArrowRight className="h-4 w-4" />
        </Link>
      )}

      {/* Stats */}
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="card p-5">
            <dd className={`font-display text-4xl font-semibold ${s.tone}`}>{s.value}</dd>
            <dt className="mt-1 text-xs font-semibold text-slate-500">{s.label}</dt>
          </div>
        ))}
      </dl>

      {/* Target */}
      <section className="card mt-6 p-6" aria-label="Daily target">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg">Today: {d.submittedToday} of {DAILY_TARGET} submitted</h2>
          <span className="text-sm font-bold text-emerald-600">{pct}%</span>
        </div>
        <div className="mt-3 h-3 overflow-hidden rounded-full bg-navy-50" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Daily target progress">
          <div className="h-full rounded-full bg-gradient-to-r from-teal-500 to-emerald-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-3 text-xs text-slate-500">
          {DAILY_TARGET} is a target, not a limit. Accurate records matter more than speed. Unfinished records stay safely in Drafts.
        </p>
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-[320px_1fr]">
        {/* Status breakdown */}
        <section className="card p-6" aria-label="Submissions by status">
          <h2 className="font-display text-lg">My submissions</h2>
          <ul className="mt-5 space-y-4">
            {STATUS_ROWS.map((r) => (
              <li key={r.key}>
                <div className="flex items-center justify-between text-xs">
                  <Link href={`/worker/my-uploads?status=${r.key}`} className="font-semibold text-navy-800 hover:underline">{r.label}</Link>
                  <span className="font-bold text-navy-900">{d.counts[r.key]}</span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-navy-50">
                  <div className={`h-full rounded-full ${r.bar}`} style={{ width: `${(d.counts[r.key] / barBase) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-xs text-slate-500">Total submitted so far: <strong className="text-navy-900">{totalSubmitted}</strong></p>
        </section>

        {/* Recent */}
        <section className="card p-6" aria-label="Recent submissions">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg">Recent submissions</h2>
            <Link href="/worker/my-uploads" className="text-xs font-semibold text-navy-800 hover:underline">View all</Link>
          </div>
          {d.recent.length > 0 ? (
            <ul className="mt-4 divide-y divide-navy-100">
              {d.recent.map((p) => (
                <li key={p.propertyId}>
                  <Link href={`/worker/my-uploads/${p.propertyId}`} className="flex flex-wrap items-center justify-between gap-3 py-3 transition hover:bg-mist/70">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-navy-900">{p.title}</p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {p.propertyId} | {labelize(p.category)} | {uniqueJoin([p.city, p.district])} | {timeAgo(p.updatedAt)}
                      </p>
                    </div>
                    <StatusBadge status={p.status} isSold={p.isSold} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="py-10 text-center">
              <p className="text-sm text-slate-600">You have not submitted any property yet.</p>
              <Link href="/worker/new-property" className="btn-gold mt-4"><FilePlus2 className="h-4 w-4" /> Add your first property</Link>
            </div>
          )}
        </section>
      </div>

      <p className="mt-6 flex items-start gap-3 rounded-2xl border border-gold-300 bg-gold-50 px-5 py-4 text-xs text-gold-900">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" />
        Privacy reminder: owner name and phone number are hidden from workers after saving. Only the CEO can view them.
      </p>
    </>
  );
}