import type { Metadata } from 'next';
import Link from 'next/link';
import { Activity, ArrowRight, ClipboardCheck } from 'lucide-react';
import StatCard from '@/components/ceo/StatCard';
import { connectDB } from '@/lib/db';
import { requireCeo } from '@/lib/rbac';
import AuditLog from '@/models/AuditLog';
import Enquiry from '@/models/Enquiry';
import JvLead from '@/models/JvLead';
import Property from '@/models/Property';
import User from '@/models/User';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Dashboard' };

/* ---------- small helpers (India time) ---------- */
const IST_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

function startOfTodayIST(now = new Date()): Date {
  const shifted = new Date(now.getTime() + IST_MS);
  shifted.setUTCHours(0, 0, 0, 0);
  return new Date(shifted.getTime() - IST_MS);
}
const dayKey = (d: Date) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);

const labelize = (v: string) =>
  v.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

function timeAgo(d: Date | string): string {
  const s = Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 1000));
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr ago`;
  const days = Math.floor(h / 24);
  if (days < 7) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

const ACTION_LABELS: Record<string, string> = {
  PROPERTY_SUBMITTED: 'submitted',
  PROPERTY_APPROVED: 'approved',
  PROPERTY_REJECTED: 'rejected',
  PROPERTY_CHANGES_REQUESTED: 'asked for changes on',
  PROPERTY_SOLD: 'marked as sold out',
  PROPERTY_AVAILABLE: 'marked as available again',
  OWNER_CONTACT_VIEWED: 'viewed owner contact of',
  WORKER_CREATED: 'created a worker account',
  WORKER_DISABLED: 'disabled a worker account',
  WORKER_ENABLED: 'enabled a worker account',
  WORKER_PASSWORD_RESET: 'reset a worker password',
  WORKER_UPDATED: 'updated a worker profile',
};

/* ---------- row shapes ---------- */
type Id = { toString(): string };

interface QueueRow {
  propertyId: string;
  title: string;
  category: string;
  city?: string;
  district?: string;
  submittedBy?: Id | null;
  submittedAt?: Date;
}
interface ActivityRow {
  _id: Id;
  actorId?: Id | null;
  action: string;
  entityType?: string;
  entityId?: string;
  createdAt: Date;
}
interface UserRow {
  _id: Id;
  name: string;
  workerId?: string;
}

export default async function CeoDashboardPage() {
  const ceo = await requireCeo();
  await connectDB();

  const todayStart = startOfTodayIST();
  const weekStart = new Date(todayStart.getTime() - 6 * DAY_MS);
  const fromWorkers = { $ne: 'customer' };

  const [
    pendingApprovals, pendingSales, available, sold, activeWorkers, newEnquiries, newJv,
    queue, weekRows, stateRows, activity,
  ] = await Promise.all([
    Property.countDocuments({ status: 'PENDING', source: fromWorkers }),
    Property.countDocuments({ status: 'PENDING', source: 'customer' }),
    Property.countDocuments({ status: 'APPROVED', isActive: true, isSold: { $ne: true } }),
    Property.countDocuments({ status: 'APPROVED', isSold: true }),
    User.countDocuments({ role: 'WORKER', isActive: { $ne: false } }),
    Enquiry.countDocuments({ status: 'NEW' }),
    JvLead.countDocuments({ status: 'NEW' }),
    Property.find({ status: 'PENDING', source: fromWorkers })
      .select('propertyId title category city district submittedBy submittedAt')
      .sort({ submittedAt: 1 })
      .limit(6)
      .lean<QueueRow[]>(),
    Property.aggregate<{ _id: string; n: number }>([
      { $match: { source: fromWorkers, status: { $ne: 'DRAFT' }, submittedAt: { $gte: weekStart } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$submittedAt', timezone: 'Asia/Kolkata' } }, n: { $sum: 1 } } },
    ]),
    Property.aggregate<{ _id: string; n: number }>([
      { $match: { status: 'APPROVED', isActive: true } },
      { $group: { _id: '$state', n: { $sum: 1 } } },
      { $sort: { n: -1 } },
      { $limit: 6 },
    ]),
    AuditLog.find().sort({ createdAt: -1 }).limit(8).lean<ActivityRow[]>(),
  ]);

  // Look up the names of workers and staff mentioned above.
  const userIds = Array.from(
    new Set(
      [...queue.map((q) => q.submittedBy), ...activity.map((a) => a.actorId)]
        .filter((v): v is Id => !!v)
        .map((v) => v.toString()),
    ),
  );
  const users = userIds.length
    ? await User.find({ _id: { $in: userIds } }).select('name workerId').lean<UserRow[]>()
    : [];
  const userById = new Map(users.map((u) => [u._id.toString(), u]));

  // Seven-day chart, oldest day first.
  const counts = new Map(weekRows.map((r) => [r._id, r.n]));
  const week = Array.from({ length: 7 }, (_, i) => {
    const start = new Date(todayStart.getTime() - (6 - i) * DAY_MS);
    return {
      key: dayKey(start),
      label: start.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' }),
      n: counts.get(dayKey(start)) ?? 0,
    };
  });
  const weekMax = Math.max(1, ...week.map((d) => d.n));
  const weekTotal = week.reduce((s, d) => s + d.n, 0);
  const stateMax = Math.max(1, ...stateRows.map((s) => s.n));

  const firstName = ceo.name.split(' ')[0];
  const today = new Date().toLocaleDateString('en-IN', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata',
  });

  return (
    <>
      <div className="mb-8">
        <h1 className="font-display text-3xl">Welcome, {firstName}</h1>
        <p className="mt-1 text-sm text-slate-600">{today}</p>
      </div>

      {pendingApprovals > 0 && (
        <Link
          href="/ceo/approvals"
          className="mb-6 flex items-center gap-3 rounded-2xl border border-gold-300 bg-gold-50 px-5 py-4 text-sm text-gold-900 transition hover:bg-gold-100"
        >
          <ClipboardCheck className="h-5 w-5 shrink-0" />
          <span className="flex-1">
            <strong>{pendingApprovals}</strong> {pendingApprovals === 1 ? 'property is' : 'properties are'} waiting for your approval.
          </span>
          <span className="inline-flex items-center gap-1 font-semibold">Review now <ArrowRight className="h-4 w-4" /></span>
        </Link>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Pending approvals" value={pendingApprovals} href="/ceo/approvals" tone="gold" />
        <StatCard label="Sale requests" value={pendingSales} href="/ceo/sale-requests" tone="violet" hint="From customers" />
        <StatCard label="Available listings" value={available} href="/ceo/properties" tone="green" />
        <StatCard label="Sold out" value={sold} href="/ceo/sold-out" tone="coral" />
        <StatCard label="Active workers" value={activeWorkers} href="/ceo/staff" tone="blue" />
        <StatCard label="New enquiries" value={newEnquiries + newJv} href="/ceo/leads" tone="navy" hint={newJv > 0 ? `${newJv} joint venture` : undefined} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {/* Weekly chart */}
        <section className="card p-6" aria-label="Worker submissions this week">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-lg">Worker submissions this week</h2>
            <span className="text-xs text-slate-500">{weekTotal} in total</span>
          </div>
          <div className="mt-6 flex h-[190px] items-end gap-3" role="img" aria-label={week.map((d) => `${d.label}: ${d.n}`).join(', ')}>
            {week.map((d) => (
              <div key={d.key} className="flex flex-1 flex-col items-center justify-end gap-1">
                <span className="text-[11px] font-bold text-navy-900">{d.n}</span>
                <div
                  className="w-full rounded-t-lg bg-gradient-to-t from-navy-900 to-teal-500"
                  style={{ height: `${Math.max(4, Math.round((d.n / weekMax) * 130))}px` }}
                />
                <span className="text-[11px] text-slate-500">{d.label}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Approval queue */}
        <section className="card p-6" aria-label="Approval queue">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg">Approval queue</h2>
            <Link href="/ceo/approvals" className="text-xs font-semibold text-navy-800 hover:underline">View all</Link>
          </div>
          {queue.length > 0 ? (
            <ul className="mt-4 divide-y divide-navy-100">
              {queue.map((q) => {
                const who = q.submittedBy ? userById.get(q.submittedBy.toString()) : null;
                return (
                  <li key={q.propertyId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-navy-900">{q.title}</p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {q.propertyId} | {labelize(q.category)} | {[q.city, q.district].filter(Boolean).join(', ')}
                        {who ? ` | ${who.name}` : ''}
                        {q.submittedAt ? ` | ${timeAgo(q.submittedAt)}` : ''}
                      </p>
                    </div>
                    <Link href={`/ceo/approvals/${q.propertyId}`} prefetch={false} className="btn-primary btn-sm">Review</Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="py-12 text-center text-sm text-slate-600">Nothing is waiting. You are all caught up.</p>
          )}
        </section>

        {/* By state */}
        <section className="card p-6" aria-label="Approved listings by state">
          <h2 className="font-display text-lg">Approved listings by state</h2>
          {stateRows.length > 0 ? (
            <ul className="mt-5 space-y-4">
              {stateRows.map((s) => (
                <li key={s._id}>
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-navy-800">{s._id}</span>
                    <span className="font-bold text-navy-900">{s.n}</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-navy-50">
                    <div className="h-full rounded-full bg-gold-gradient" style={{ width: `${(s.n / stateMax) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-12 text-center text-sm text-slate-600">No approved listings yet.</p>
          )}
        </section>

        {/* Recent activity */}
        <section className="card p-6" aria-label="Recent activity">
          <h2 className="flex items-center gap-2 font-display text-lg"><Activity className="h-4 w-4 text-gold-600" /> Recent activity</h2>
          {activity.length > 0 ? (
            <ul className="mt-4 space-y-4">
              {activity.map((a) => {
                const actor = a.actorId ? userById.get(a.actorId.toString())?.name ?? 'Someone' : 'System';
                const what = ACTION_LABELS[a.action] ?? labelize(a.action).toLowerCase();
                const target = a.entityType === 'Property' && a.entityId ? a.entityId : '';
                return (
                  <li key={a._id.toString()} className="flex gap-3 text-sm">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-gold-500" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-slate-700">
                        <strong className="text-navy-900">{actor}</strong> {what}
                        {target ? (
                          <> <Link href={`/ceo/approvals/${target}`} prefetch={false} className="font-semibold text-navy-800 hover:underline">{target}</Link></>
                        ) : null}
                      </p>
                      <p className="text-xs text-slate-400">{timeAgo(a.createdAt)}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="py-12 text-center text-sm text-slate-600">Activity will appear here.</p>
          )}
        </section>
      </div>
    </>
  );
}