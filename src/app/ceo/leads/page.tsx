import type { Metadata } from 'next';
import Link from 'next/link';
import type { Model } from 'mongoose';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Inbox, Mail, MessageCircle, Phone, Search, Trash2 } from 'lucide-react';
import { audit } from '@/lib/audit';
import { connectDB } from '@/lib/db';
import { requireCeo } from '@/lib/rbac';
import Enquiry from '@/models/Enquiry';
import JvLead from '@/models/JvLead';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Enquiries & JV Leads' };

const PAGE_SIZE = 20;
const OBJECT_ID = /^[a-f\d]{24}$/i;
const STATUSES = ['NEW', 'CONTACTED', 'CLOSED'];
const STATUS_STYLE: Record<string, string> = { NEW: 'bg-blue-500 text-white', CONTACTED: 'bg-gold-300 text-navy-950', CLOSED: 'bg-emerald-500 text-white' };
const INTEREST: Record<string, string> = { BUY: 'Buying', SELL: 'Selling', JOINT_VENTURE: 'Joint venture', OTHER_SERVICE: 'Other service', OTHER: 'Other' };
const PROPOSAL: Record<string, string> = { LANDOWNER: 'Landowner JV', DEVELOPER: 'Developer partnership', COMMERCIAL_INDUSTRIAL: 'Commercial / industrial', OTHER: 'Other' };
const UNIT: Record<string, string> = { ACRE: 'acres', CENT: 'cents', GROUND: 'grounds', SQFT: 'sq.ft' };

type Tab = 'enquiries' | 'jv';
type AnyModel = Model<Record<string, unknown>>;
const modelFor = (tab: Tab) => (tab === 'jv' ? JvLead : Enquiry) as unknown as AnyModel;

type Search = { [key: string]: string | string[] | undefined };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const text = (v: FormDataEntryValue | null, max: number) => String(v ?? '').trim().slice(0, max);
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const fmt = (d: Date | string) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });

function safeBack(raw: FormDataEntryValue | null): string {
  const v = String(raw ?? '');
  return v.startsWith('/ceo/leads') && !v.includes('\\') ? v.slice(0, 400) : '/ceo/leads';
}
function go(path: string, params: Record<string, string>): never {
  const u = new URL(path, 'http://local');
  ['ok', 'e'].forEach((k) => u.searchParams.delete(k));
  Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
  redirect(u.pathname + u.search);
}
const tabOf = (v: FormDataEntryValue | string | null): Tab => (v === 'jv' ? 'jv' : 'enquiries');

/* ---------- server actions ---------- */
async function updateLead(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const back = safeBack(formData.get('back'));
  const tab = tabOf(formData.get('tab'));
  const id = text(formData.get('id'), 40);
  const status = text(formData.get('status'), 12);
  if (!OBJECT_ID.test(id) || !STATUSES.includes(status)) go(back, { e: 'INVALID' });

  await connectDB();
  const done = await modelFor(tab).findOneAndUpdate(
    { _id: id },
    { $set: { status, assignedTo: text(formData.get('assignedTo'), 60), notes: text(formData.get('notes'), 1000) } },
  ).select('_id').lean();
  if (!done) go(back, { e: 'NOT_FOUND' });

  await audit({ actorId: ceo.id, action: 'LEAD_UPDATED', entityType: tab === 'jv' ? 'JvLead' : 'Enquiry', entityId: id, details: { status } });
  revalidatePath('/ceo/leads');
  revalidatePath('/ceo');
  go(back, { ok: 'SAVED' });
}

async function deleteLead(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const back = safeBack(formData.get('back'));
  const tab = tabOf(formData.get('tab'));
  const id = text(formData.get('id'), 40);
  if (!OBJECT_ID.test(id)) go(back, { e: 'INVALID' });

  await connectDB();
  const gone = await modelFor(tab).findOneAndDelete({ _id: id }).select('_id').lean();
  if (!gone) go(back, { e: 'NOT_FOUND' });

  await audit({ actorId: ceo.id, action: 'LEAD_DELETED', entityType: tab === 'jv' ? 'JvLead' : 'Enquiry', entityId: id });
  revalidatePath('/ceo/leads');
  revalidatePath('/ceo');
  go(back, { ok: 'DELETED' });
}

/* ---------- page ---------- */
interface Lead {
  _id: { toString(): string };
  name: string;
  phone?: string;
  email?: string;
  message?: string;
  status?: string;
  assignedTo?: string;
  notes?: string;
  createdAt: Date;
  // enquiries
  source?: string;
  interest?: string;
  propertyId?: string;
  propertyTitle?: string;
  // joint venture
  company?: string;
  state?: string;
  district?: string;
  city?: string;
  landSize?: number | null;
  landSizeUnit?: string;
  proposalType?: string;
}

export default async function LeadsPage({ searchParams }: { searchParams: Search }) {
  await requireCeo();
  await connectDB();

  const tab = tabOf(one(searchParams.tab));
  const statusRaw = one(searchParams.status).toUpperCase();
  const status = STATUSES.includes(statusRaw) ? statusRaw : 'ALL';
  const q = one(searchParams.q).trim().slice(0, 60);
  const page = Math.max(1, Math.min(500, parseInt(one(searchParams.page), 10) || 1));

  const Lead = modelFor(tab);
  const filter: Record<string, unknown> = {};
  if (status !== 'ALL') filter.status = status;
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: rx }, { phone: rx }, { email: rx }, { message: rx }];
  }

  const [rows, total, statusRows, newEnquiries, newJv] = await Promise.all([
    Lead.find(filter).sort({ createdAt: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean<Lead[]>(),
    Lead.countDocuments(filter),
    Lead.aggregate<{ _id: string; n: number }>([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    Enquiry.countDocuments({ status: 'NEW' }),
    JvLead.countDocuments({ status: 'NEW' }),
  ]);

  const counts: Record<string, number> = Object.fromEntries(statusRows.map((r) => [r._id, r.n]));
  const totalAll = Object.values(counts).reduce((a, b) => a + b, 0);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const href = (extra: { tab?: Tab; status?: string; page?: number } = {}) => {
    const p = new URLSearchParams();
    const t = extra.tab ?? tab;
    const s = extra.status ?? status;
    if (t === 'jv') p.set('tab', 'jv');
    if (s !== 'ALL') p.set('status', s);
    if (q && !extra.tab) p.set('q', q);
    if (extra.page && extra.page > 1) p.set('page', String(extra.page));
    const qs = p.toString();
    return qs ? `/ceo/leads?${qs}` : '/ceo/leads';
  };
  const backHref = href({ page });

  const okMsg = one(searchParams.ok) === 'SAVED' ? 'Saved.' : one(searchParams.ok) === 'DELETED' ? 'Lead deleted.' : '';
  const errMsg = one(searchParams.e) ? 'That request could not be completed.' : '';

  return (
    <>
      <div className="mb-8">
        <h1 className="font-display text-3xl">Enquiries &amp; joint venture leads</h1>
        <p className="mt-1 text-sm text-slate-600">Everything visitors send from the website. Update the status, note who is handling it, and keep private notes.</p>
      </div>

      {okMsg && <p className="mb-6 flex items-center gap-3 rounded-2xl border border-teal-500/30 bg-teal-500/5 px-5 py-3 text-sm text-teal-700" role="status"><CheckCircle2 className="h-5 w-5 shrink-0" /> {okMsg}</p>}
      {errMsg && <p className="mb-6 flex items-center gap-3 rounded-2xl border border-coral-500/40 bg-coral-500/10 px-5 py-3 text-sm text-coral-700" role="alert"><AlertTriangle className="h-5 w-5 shrink-0" /> {errMsg}</p>}

      <div className="flex flex-wrap gap-2">
        {([['enquiries', 'Enquiries', newEnquiries], ['jv', 'Joint venture leads', newJv]] as const).map(([key, label, n]) => (
          <Link key={key} href={href({ tab: key, status: 'ALL', page: 1 })} aria-current={tab === key ? 'page' : undefined}
            className={`rounded-full px-5 py-2.5 text-sm font-semibold transition ${tab === key ? 'bg-navy-900 text-white shadow-card' : 'bg-white text-navy-800 hover:bg-navy-50'}`}>
            {label} {n > 0 && <span className="ml-1 rounded-full bg-coral-500 px-2 py-0.5 text-[10px] font-bold text-white">{n} new</span>}
          </Link>
        ))}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
          {['ALL', ...STATUSES].map((s) => (
            <Link key={s} href={href({ status: s, page: 1 })} aria-current={status === s ? 'page' : undefined}
              className={`rounded-full px-4 py-2 text-xs font-semibold transition ${status === s ? 'bg-teal-600 text-white' : 'bg-white text-navy-800 hover:bg-navy-50'}`}>
              {s === 'ALL' ? 'All' : s.charAt(0) + s.slice(1).toLowerCase()} <span className="ml-1 opacity-70">{s === 'ALL' ? totalAll : counts[s] ?? 0}</span>
            </Link>
          ))}
        </nav>
        <form method="get" action="/ceo/leads" className="flex gap-2" role="search">
          {tab === 'jv' && <input type="hidden" name="tab" value="jv" />}
          {status !== 'ALL' && <input type="hidden" name="status" value={status} />}
          <input name="q" defaultValue={q} placeholder="Name, phone, email or message" className="input w-64" aria-label="Search leads" />
          <button type="submit" className="btn-primary btn-sm" aria-label="Search"><Search className="h-4 w-4" /></button>
        </form>
      </div>

      {rows.length === 0 ? (
        <div className="card mt-6 px-6 py-16 text-center">
          <Inbox className="mx-auto h-10 w-10 text-navy-300" />
          <h2 className="mt-4 font-display text-xl">Nothing here yet</h2>
          <p className="mt-2 text-sm text-slate-600">{q || status !== 'ALL' ? 'No records match this filter.' : 'New messages from the website will appear here.'}</p>
        </div>
      ) : (
        <ul className="mt-6 space-y-4">
          {rows.map((l) => {
            const id = l._id.toString();
            const st = l.status ?? 'NEW';
            const digits = (l.phone ?? '').replace(/\D/g, '').slice(-10);
            const place = [l.city, l.district, l.state].filter(Boolean).join(', ');
            return (
              <li key={id} className="card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-lg">{l.name}</h2>
                      <span className={`badge ${STATUS_STYLE[st] ?? STATUS_STYLE.NEW}`}>{st.charAt(0) + st.slice(1).toLowerCase()}</span>
                      {tab === 'enquiries' && l.interest ? <span className="badge bg-navy-50 text-navy-700">{INTEREST[l.interest] ?? l.interest}</span> : null}
                      {tab === 'jv' && l.proposalType ? <span className="badge bg-navy-50 text-navy-700">{PROPOSAL[l.proposalType] ?? l.proposalType}</span> : null}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{fmt(l.createdAt)}{l.company ? ` | ${l.company}` : ''}{l.assignedTo ? ` | Handled by ${l.assignedTo}` : ''}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {l.phone && <a href={`tel:+91${digits}`} className="btn-outline btn-sm"><Phone className="h-4 w-4" /> {l.phone}</a>}
                    {digits.length === 10 && <a href={`https://wa.me/91${digits}`} target="_blank" rel="noopener noreferrer" className="btn btn-sm bg-[#25D366] text-white hover:brightness-95"><MessageCircle className="h-4 w-4" /> WhatsApp</a>}
                    {l.email && <a href={`mailto:${l.email}`} className="btn-outline btn-sm"><Mail className="h-4 w-4" /> Email</a>}
                  </div>
                </div>

                {tab === 'enquiries' && l.propertyId ? (
                  <p className="mt-3 text-sm text-slate-600">About property <Link href={`/ceo/approvals/${l.propertyId}`} prefetch={false} className="font-semibold text-navy-800 underline-offset-4 hover:underline">{l.propertyId}</Link>{l.propertyTitle ? ` (${l.propertyTitle})` : ''}</p>
                ) : null}
                {tab === 'jv' && (place || l.landSize) ? (
                  <p className="mt-3 text-sm text-slate-600">{place}{l.landSize ? ` | ${l.landSize} ${UNIT[l.landSizeUnit ?? ''] ?? ''}` : ''}</p>
                ) : null}
                {l.message ? <p className="mt-3 whitespace-pre-line rounded-xl bg-mist px-4 py-3 text-sm leading-relaxed text-slate-700">{l.message}</p> : null}

                <details className="mt-4 border-t border-navy-100 pt-4">
                  <summary className="cursor-pointer text-sm font-semibold text-navy-800">Update status and notes</summary>
                  <form action={updateLead} className="mt-4 grid gap-4 sm:grid-cols-2">
                    <input type="hidden" name="id" value={id} /><input type="hidden" name="tab" value={tab} /><input type="hidden" name="back" value={backHref} />
                    <div>
                      <label className="label" htmlFor={`st-${id}`}>Status</label>
                      <select id={`st-${id}`} name="status" defaultValue={st} className="input">
                        {STATUSES.map((s) => <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="label" htmlFor={`as-${id}`}>Handled by (optional)</label>
                      <input id={`as-${id}`} name="assignedTo" defaultValue={l.assignedTo ?? ''} maxLength={60} placeholder="Name of the team member" className="input" />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="label" htmlFor={`no-${id}`}>Private notes (never shown to visitors)</label>
                      <textarea id={`no-${id}`} name="notes" defaultValue={l.notes ?? ''} maxLength={1000} rows={3} className="input resize-y" />
                    </div>
                    <div className="sm:col-span-2"><button type="submit" className="btn-primary btn-sm">Save</button></div>
                  </form>
                  <details className="mt-4 rounded-xl border border-coral-500/30 p-3">
                    <summary className="cursor-pointer text-sm font-semibold text-coral-700">Delete this lead</summary>
                    <p className="mt-2 text-xs text-slate-600">Use this for spam. It cannot be undone.</p>
                    <form action={deleteLead} className="mt-3">
                      <input type="hidden" name="id" value={id} /><input type="hidden" name="tab" value={tab} /><input type="hidden" name="back" value={backHref} />
                      <button type="submit" className="btn-danger btn-sm"><Trash2 className="h-4 w-4" /> Yes, delete</button>
                    </form>
                  </details>
                </details>
              </li>
            );
          })}
        </ul>
      )}

      {totalPages > 1 && (
        <nav aria-label="Pagination" className="mt-8 flex items-center justify-center gap-3">
          {page > 1 && <Link href={href({ page: page - 1 })} className="btn-outline btn-sm" rel="prev"><ChevronLeft className="h-4 w-4" /> Previous</Link>}
          <span className="text-xs font-semibold text-slate-600">Page {page} of {totalPages}</span>
          {page < totalPages && <Link href={href({ page: page + 1 })} className="btn-outline btn-sm" rel="next">Next <ChevronRight className="h-4 w-4" /></Link>}
        </nav>
      )}
    </>
  );
}