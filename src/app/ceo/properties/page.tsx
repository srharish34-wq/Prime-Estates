import type { Metadata } from 'next';
import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  AlertTriangle, Archive, ArchiveRestore, CheckCircle2, ChevronLeft, ChevronRight, ExternalLink, FolderSearch, Pencil, Search,
} from 'lucide-react';
import { audit } from '@/lib/audit';
import { CATEGORY_OPTIONS } from '@/lib/constants';
import { connectDB } from '@/lib/db';
import { requireCeo } from '@/lib/rbac';
import Property from '@/models/Property';
import User from '@/models/User';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'All Properties' };

/* ---------- constants and helpers ---------- */
const PAGE_SIZE = 25;
const PROPERTY_ID = /^PE-\d{4}-\d{5}$/;
const OBJECT_ID = /^[a-f\d]{24}$/i;
const STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'NEEDS_CORRECTION'];
const CATEGORY_KEYS: string[] = CATEGORY_OPTIONS.map((c) => c.value);

type Search = { [key: string]: string | string[] | undefined };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const text = (v: FormDataEntryValue | null, max: number) => String(v ?? '').trim().slice(0, max);
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const labelize = (v: string) => v.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

function formatPrice(price?: number | null, onRequest?: boolean): string {
  if (onRequest || !price || price <= 0) return 'On request';
  const t = (n: number) => String(Math.round(n * 100) / 100);
  if (price >= 1e7) return `Rs. ${t(price / 1e7)} Cr`;
  if (price >= 1e5) return `Rs. ${t(price / 1e5)} Lakh`;
  return `Rs. ${price.toLocaleString('en-IN')}`;
}

/** Redirects to a page of this admin area with a message in the address. Never returns. */
function go(path: string, params: Record<string, string>): never {
  const u = new URL(path, 'http://local');
  ['ok', 'e', 'id'].forEach((k) => u.searchParams.delete(k));
  Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
  redirect(u.pathname + u.search);
}

/** Only allow going back to this same page (blocks open-redirect tricks). */
function safeBack(raw: FormDataEntryValue | null): string {
  const v = String(raw ?? '');
  return v.startsWith('/ceo/properties') && !v.includes('\\') ? v.slice(0, 600) : '/ceo/properties';
}

function revalidatePublic(id: string) {
  revalidatePath('/');
  revalidatePath('/buy');
  revalidatePath(`/property/${id}`);
  revalidatePath('/ceo');
  revalidatePath('/ceo/properties');
}

/* ---------- server actions ---------- */
async function archiveAction(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const back = safeBack(formData.get('back'));
  const id = text(formData.get('id'), 20).toUpperCase();
  const restore = formData.get('to') === 'restore';
  if (!PROPERTY_ID.test(id)) go(back, { e: 'INVALID' });

  await connectDB();
  // Only approved listings can be hidden or shown again.
  const found = await Property.findOneAndUpdate({ propertyId: id, status: 'APPROVED' }, { $set: { isActive: restore } })
    .select('_id')
    .lean();
  if (!found) go(back, { e: 'NOT_FOUND' });

  await audit({ actorId: ceo.id, action: restore ? 'PROPERTY_RESTORED' : 'PROPERTY_ARCHIVED', entityType: 'Property', entityId: id });
  revalidatePublic(id);
  go(back, { ok: restore ? 'RESTORED' : 'ARCHIVED', id });
}

async function updateAction(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const back = safeBack(formData.get('back'));
  const id = text(formData.get('id'), 20).toUpperCase();
  if (!PROPERTY_ID.test(id)) go(back, { e: 'INVALID' });

  // On a mistake the edit panel stays open.
  const here = new URL(back, 'http://local');
  here.searchParams.set('edit', id);
  const editPath = here.pathname + here.search;

  const title = text(formData.get('title'), 120);
  const description = String(formData.get('description') ?? '').trim().slice(0, 2000);
  const onRequest = formData.get('priceOnRequest') === 'on';
  const priceDigits = text(formData.get('price'), 14).replace(/\D/g, '');
  const price = priceDigits ? Number(priceDigits) : null;

  if (title.length < 5) go(editPath, { e: 'TITLE' });
  if (description.length < 20) go(editPath, { e: 'DESCRIPTION' });
  if (!onRequest && !(price && price > 0)) go(editPath, { e: 'PRICE' });

  await connectDB();
  const next = { title, description, priceOnRequest: onRequest, price: onRequest ? null : price };
  const before = await Property.findOneAndUpdate({ propertyId: id, status: { $ne: 'DRAFT' } }, { $set: next })
    .select('title price priceOnRequest')
    .lean<{ title: string; price?: number | null; priceOnRequest?: boolean } | null>();
  if (!before) go(back, { e: 'NOT_FOUND' });

  await audit({
    actorId: ceo.id,
    action: 'PROPERTY_EDITED',
    entityType: 'Property',
    entityId: id,
    details: { before: { title: before.title, price: before.price ?? null, priceOnRequest: !!before.priceOnRequest }, after: { title, price: next.price, priceOnRequest: onRequest } },
  });
  revalidatePublic(id);
  go(back, { ok: 'UPDATED', id });
}

/* ---------- page ---------- */
const OK: Record<string, string> = {
  ARCHIVED: 'was hidden from the website. You can show it again any time.',
  RESTORED: 'is visible on the website again.',
  UPDATED: 'was updated.',
};
const ERR: Record<string, string> = {
  INVALID: 'That request was not valid.',
  NOT_FOUND: 'That property could not be found (only approved listings can be hidden).',
  TITLE: 'The title must be at least 5 characters.',
  DESCRIPTION: 'The description must be at least 20 characters.',
  PRICE: 'Enter the price, or tick "Price on request".',
};
const STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'Pending', cls: 'bg-gold-300 text-navy-950' },
  NEEDS_CORRECTION: { label: 'Needs correction', cls: 'bg-violet-500 text-white' },
  REJECTED: { label: 'Rejected', cls: 'bg-coral-500 text-white' },
  APPROVED: { label: 'Approved', cls: 'bg-emerald-500 text-white' },
};

interface Row {
  propertyId: string;
  title: string;
  category: string;
  city?: string;
  district?: string;
  status: string;
  source?: string;
  isActive?: boolean;
  isSold?: boolean;
  price?: number | null;
  priceOnRequest?: boolean;
  ownerPhoneMasked?: string;
  submittedBy?: { toString(): string } | null;
}

export default async function PropertiesPage({ searchParams }: { searchParams: Search }) {
  await requireCeo();
  await connectDB();

  /* read and clean every filter from the address */
  const q = one(searchParams.q).trim().slice(0, 60);
  const statusRaw = one(searchParams.status).toUpperCase();
  const status = STATUSES.includes(statusRaw) ? statusRaw : 'ALL';
  const sourceRaw = one(searchParams.source);
  const source = sourceRaw === 'worker' || sourceRaw === 'customer' ? sourceRaw : 'all';
  const worker = OBJECT_ID.test(one(searchParams.worker)) ? one(searchParams.worker) : '';
  const state = one(searchParams.state).trim().slice(0, 40);
  const catRaw = one(searchParams.category).toUpperCase();
  const category = CATEGORY_KEYS.includes(catRaw) ? catRaw : '';
  const availRaw = one(searchParams.availability);
  const availability = availRaw === 'available' || availRaw === 'sold' ? availRaw : 'all';
  const visRaw = one(searchParams.visibility);
  const visibility = visRaw === 'live' || visRaw === 'archived' ? visRaw : 'all';
  const page = Math.max(1, Math.min(500, parseInt(one(searchParams.page), 10) || 1));
  const editRaw = one(searchParams.edit).toUpperCase();
  const editId = PROPERTY_ID.test(editRaw) ? editRaw : '';

  const filter: Record<string, unknown> = { status: status === 'ALL' ? { $ne: 'DRAFT' } : status };
  if (source === 'customer') filter.source = 'customer';
  if (source === 'worker') filter.source = { $ne: 'customer' };
  if (worker) filter.submittedBy = worker;
  if (state) filter.state = state;
  if (category) filter.category = category;
  if (availability === 'available') filter.isSold = { $ne: true };
  if (availability === 'sold') filter.isSold = true;
  if (visibility === 'live') {
    filter.isActive = { $ne: false };
    if (status === 'ALL') filter.status = 'APPROVED';
  }
  if (visibility === 'archived') filter.isActive = false;
  if (q) {
    if (PROPERTY_ID.test(q.toUpperCase())) filter.propertyId = q.toUpperCase();
    else {
      const rx = new RegExp(escapeRegex(q), 'i');
      filter.$or = [{ propertyId: rx }, { title: rx }, { city: rx }, { district: rx }];
    }
  }

  const [rows, total, workers, states, editing] = await Promise.all([
    Property.find(filter)
      .select('propertyId title category city district status source isActive isSold price priceOnRequest ownerPhoneMasked submittedBy')
      .sort({ updatedAt: -1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .lean<Row[]>(),
    Property.countDocuments(filter),
    User.find({ role: 'WORKER' }).select('name workerId').sort({ name: 1 }).limit(300).lean<{ _id: { toString(): string }; name: string; workerId?: string }[]>(),
    Property.distinct('state', { status: { $ne: 'DRAFT' } }) as Promise<string[]>,
    editId
      ? Property.findOne({ propertyId: editId, status: { $ne: 'DRAFT' } })
          .select('propertyId title description price priceOnRequest')
          .lean<{ propertyId: string; title: string; description?: string; price?: number | null; priceOnRequest?: boolean } | null>()
      : Promise.resolve(null),
  ]);

  const workerName = new Map(workers.map((w) => [w._id.toString(), w.name]));
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const current: Record<string, string | number | undefined> = {
    q, status, source, worker, state, category, availability, visibility, page: page > 1 ? page : undefined,
  };
  const href = (extra: Record<string, string | number | undefined> = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...current, ...extra })) {
      if (v === undefined || v === '' || v === 'ALL' || v === 'all') continue;
      p.set(k, String(v));
    }
    const qs = p.toString();
    return qs ? `/ceo/properties?${qs}` : '/ceo/properties';
  };
  const backHref = href(); // without "edit", so saving closes the panel

  const okKey = one(searchParams.ok);
  const okId = one(searchParams.id).toUpperCase();
  const okMsg = OK[okKey] && PROPERTY_ID.test(okId) ? `${okId} ${OK[okKey]}` : '';
  const errMsg = ERR[one(searchParams.e)] ?? '';
  const hasFilters = !!(q || status !== 'ALL' || source !== 'all' || worker || state || category || availability !== 'all' || visibility !== 'all');

  return (
    <>
      <div className="mb-8">
        <h1 className="font-display text-3xl">All properties</h1>
        <p className="mt-1 text-sm text-slate-600">Search every record by property ID, worker, place, category and status. Drafts stay private to the worker.</p>
      </div>

      {okMsg && <p className="mb-6 flex items-center gap-3 rounded-2xl border border-teal-500/30 bg-teal-500/5 px-5 py-3 text-sm text-teal-700" role="status"><CheckCircle2 className="h-5 w-5 shrink-0" /> {okMsg}</p>}
      {errMsg && <p className="mb-6 flex items-center gap-3 rounded-2xl border border-coral-500/40 bg-coral-500/10 px-5 py-3 text-sm text-coral-700" role="alert"><AlertTriangle className="h-5 w-5 shrink-0" /> {errMsg}</p>}

      {/* Edit panel */}
      {editing && (
        <section className="card mb-8 border-2 border-gold-300 p-6" aria-label="Edit property">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-xl">Edit {editing.propertyId}</h2>
              <p className="mt-1 text-xs text-slate-500">Changes go live straight away for approved listings. The old values are kept in the audit log.</p>
            </div>
            <Link href={backHref} className="btn-outline btn-sm">Cancel</Link>
          </div>
          <form action={updateAction} className="mt-5 space-y-4">
            <input type="hidden" name="id" value={editing.propertyId} />
            <input type="hidden" name="back" value={backHref} />
            <div>
              <label className="label" htmlFor="e-title">Title</label>
              <input id="e-title" name="title" defaultValue={editing.title} required minLength={5} maxLength={120} className="input" />
            </div>
            <div className="grid gap-4 sm:grid-cols-[220px_1fr] sm:items-end">
              <div>
                <label className="label" htmlFor="e-price">Price (Rs.)</label>
                <input id="e-price" name="price" inputMode="numeric" defaultValue={editing.price ? String(editing.price) : ''} className="input" />
              </div>
              <label className="flex items-center gap-2 pb-2.5 text-sm text-slate-600">
                <input type="checkbox" name="priceOnRequest" defaultChecked={!!editing.priceOnRequest} className="h-4 w-4 rounded border-navy-200 accent-navy-900" /> Price on request
              </label>
            </div>
            <div>
              <label className="label" htmlFor="e-desc">Description</label>
              <textarea id="e-desc" name="description" rows={5} defaultValue={editing.description ?? ''} required minLength={20} maxLength={2000} className="input resize-y" />
            </div>
            <button type="submit" className="btn-gold">Save changes</button>
          </form>
        </section>
      )}

      {/* Filters (a plain form, works without JavaScript) */}
      <form method="get" action="/ceo/properties" className="card p-5" role="search">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-2">
            <label className="label" htmlFor="f-q">Search</label>
            <input id="f-q" name="q" defaultValue={q} placeholder="Property ID (PE-2026-00124), title or place" className="input" />
          </div>
          <div>
            <label className="label" htmlFor="f-status">Status</label>
            <select id="f-status" name="status" defaultValue={status} className="input">
              <option value="ALL">All statuses</option>
              {STATUSES.map((s) => <option key={s} value={s}>{STATUS_STYLE[s].label}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-source">Submitted by</label>
            <select id="f-source" name="source" defaultValue={source} className="input">
              <option value="all">Workers and customers</option>
              <option value="worker">Workers only</option>
              <option value="customer">Customers only</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-worker">Worker</label>
            <select id="f-worker" name="worker" defaultValue={worker} className="input">
              <option value="">All workers</option>
              {workers.map((w) => <option key={w._id.toString()} value={w._id.toString()}>{w.name}{w.workerId ? ` (${w.workerId})` : ''}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-state">State</label>
            <select id="f-state" name="state" defaultValue={state} className="input">
              <option value="">All states</option>
              {states.sort().map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-category">Category</label>
            <select id="f-category" name="category" defaultValue={category} className="input">
              <option value="">All categories</option>
              {CATEGORY_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="f-avail">Availability</label>
              <select id="f-avail" name="availability" defaultValue={availability} className="input">
                <option value="all">All</option><option value="available">Available</option><option value="sold">Sold out</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="f-vis">On website</label>
              <select id="f-vis" name="visibility" defaultValue={visibility} className="input">
                <option value="all">All</option><option value="live">Live</option><option value="archived">Hidden</option>
              </select>
            </div>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button type="submit" className="btn-primary btn-sm"><Search className="h-4 w-4" /> Search</button>
          {hasFilters && <Link href="/ceo/properties" className="btn-outline btn-sm">Clear filters</Link>}
          <span className="text-xs text-slate-500">{total.toLocaleString('en-IN')} {total === 1 ? 'record' : 'records'} found</span>
        </div>
      </form>

      {rows.length === 0 ? (
        <div className="card mt-6 px-6 py-16 text-center">
          <FolderSearch className="mx-auto h-10 w-10 text-navy-300" />
          <h2 className="mt-4 font-display text-xl">No properties found</h2>
          <p className="mt-2 text-sm text-slate-600">Try a different search or clear the filters.</p>
        </div>
      ) : (
        <div className="card mt-6 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead className="bg-navy-900 text-xs uppercase tracking-wider text-white">
                <tr>
                  {['Property ID', 'Title', 'Submitted by', 'Category', 'Location', 'Price', 'Owner phone', 'Status'].map((h) => <th key={h} scope="col" className="px-4 py-3 font-semibold">{h}</th>)}
                  <th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-100">
                {rows.map((r) => {
                  const st = STATUS_STYLE[r.status] ?? STATUS_STYLE.PENDING;
                  const by = r.source === 'customer' ? 'Customer' : r.submittedBy ? workerName.get(r.submittedBy.toString()) ?? 'Worker' : 'Worker';
                  const archived = r.isActive === false;
                  return (
                    <tr key={r.propertyId} className={`transition hover:bg-mist/70 ${archived ? 'opacity-70' : ''}`}>
                      <td className="whitespace-nowrap px-4 py-3 font-semibold">
                        <Link href={`/ceo/approvals/${r.propertyId}`} prefetch={false} className="text-navy-800 underline-offset-4 hover:underline">{r.propertyId}</Link>
                      </td>
                      <td className="max-w-[200px] truncate px-4 py-3 text-navy-900">{r.title}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">{by}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">{labelize(r.category)}</td>
                      <td className="px-4 py-3 text-slate-600">{[r.city, r.district].filter(Boolean).join(', ')}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatPrice(r.price, r.priceOnRequest)}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600">{r.ownerPhoneMasked || '-'}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex flex-wrap gap-1">
                          <span className={`badge ${st.cls}`}>{st.label}</span>
                          {r.isSold && <span className="badge bg-coral-600 text-white">SOLD OUT</span>}
                          {archived && <span className="badge bg-slate-500 text-white">Hidden</span>}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-2">
                          <Link href={href({ edit: r.propertyId })} className="btn-outline btn-sm" aria-label={`Edit ${r.propertyId}`}><Pencil className="h-3.5 w-3.5" /> Edit</Link>
                          {r.status === 'APPROVED' && !archived && (
                            <a href={`/property/${r.propertyId}`} target="_blank" rel="noopener noreferrer" className="btn-outline btn-sm" aria-label={`View ${r.propertyId} on the website`}><ExternalLink className="h-3.5 w-3.5" /></a>
                          )}
                          {r.status === 'APPROVED' && (
                            <form action={archiveAction}>
                              <input type="hidden" name="id" value={r.propertyId} />
                              <input type="hidden" name="to" value={archived ? 'restore' : 'archive'} />
                              <input type="hidden" name="back" value={backHref} />
                              <button type="submit" className="btn-outline btn-sm" aria-label={`${archived ? 'Show' : 'Hide'} ${r.propertyId} on the website`}>
                                {archived ? <><ArchiveRestore className="h-3.5 w-3.5" /> Show</> : <><Archive className="h-3.5 w-3.5" /> Hide</>}
                              </button>
                            </form>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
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