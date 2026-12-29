'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Ban, ExternalLink, Loader2, RotateCcw, Search } from 'lucide-react';
import { toast } from 'sonner';
import { formatPrice, labelize, uniqueJoin } from '@/lib/format';

interface Item {
  propertyId: string;
  title: string;
  category: string;
  subtype: string;
  state: string;
  district: string;
  city: string;
  status: string;
  isActive: boolean;
  isSold: boolean;
  price: number | null;
  priceOnRequest: boolean;
}

const PROPERTY_ID = /^PE-\d{4}-\d{5}$/;
const IST_MS = 5.5 * 60 * 60 * 1000;
const todayIST = () => new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

interface CallResult {
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
  error?: string;
}

/** POST or DELETE with a clean result. It never throws. */
async function call(url: string, method: 'POST' | 'DELETE', body?: unknown): Promise<CallResult> {
  try {
    const res = await fetch(url, {
      method,
      cache: 'no-store',
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    let parsed: unknown = null;
    try {
      parsed = await res.json();
    } catch {
      /* empty body */
    }
    const data = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    if (res.ok) return { ok: true, status: res.status, data };
    return {
      ok: false,
      status: res.status,
      data,
      error:
        typeof data.error === 'string'
          ? data.error
          : res.status === 429
            ? 'Too many changes. Please wait a moment.'
            : 'Something went wrong. Please try again.',
    };
  } catch {
    return { ok: false, status: 0, data: {}, error: 'Network problem. Please check your internet connection and try again.' };
  }
}

/* ---------- one search result ---------- */
interface RowProps {
  item: Item;
  soldAt?: string;
  onChanged: (next: Item, soldAt?: string) => void;
  onStale: () => void;
}

function ResultRow({ item, soldAt, onChanged, onStale }: RowProps) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [soldOn, setSoldOn] = useState(todayIST);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const base = `/api/ceo/properties/${encodeURIComponent(item.propertyId)}/sold`;

  async function markSold(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const res = await call(base, 'POST', { note: note.trim(), soldOn });
    setBusy(false);

    if (!res.ok) {
      setError(res.error ?? 'Something went wrong.');
      if (res.status === 404 || res.status === 409) onStale(); // someone else changed it first
      return;
    }
    const at = typeof res.data.soldAt === 'string' ? res.data.soldAt : new Date().toISOString();
    toast.success(`${item.propertyId} is now marked as SOLD OUT.`);
    setOpen(false);
    setNote('');
    onChanged({ ...item, isSold: true }, at);
  }

  async function markAvailable() {
    if (busy) return;
    setBusy(true);
    setError('');
    const res = await call(base, 'DELETE');
    setBusy(false);

    if (!res.ok) {
      setError(res.error ?? 'Something went wrong.');
      if (res.status === 404 || res.status === 409) onStale();
      return;
    }
    toast.success(`${item.propertyId} is available again.`);
    setOpen(false);
    onChanged({ ...item, isSold: false });
  }

  const place = uniqueJoin([item.city, item.district, item.state]);
  const formId = `so-${item.propertyId}`;

  return (
    <li className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-500">{item.propertyId}</p>
          <h3 className="truncate font-display text-lg">{item.title}</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {labelize(item.category)} | {place} | {formatPrice(item.price, item.priceOnRequest)}
          </p>
          {item.isSold && soldAt ? <p className="mt-1 text-xs text-coral-700">Sold on {fmtDate(soldAt)}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {item.isSold ? (
            <span className="badge bg-coral-600 text-white">SOLD OUT</span>
          ) : (
            <span className="badge bg-emerald-500 text-white">Available</span>
          )}
          {!item.isActive ? <span className="badge bg-slate-500 text-white">Hidden</span> : null}
          {item.isActive ? (
            <a href={`/property/${item.propertyId}`} target="_blank" rel="noopener noreferrer" className="btn-outline btn-sm">
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> View
              <span className="sr-only"> on the website (opens in a new tab)</span>
            </a>
          ) : null}
        </div>
      </div>

      <div className="mt-4">
        {item.isSold ? (
          open ? (
            <div className="max-w-md rounded-xl border border-navy-100 p-3">
              <p className="text-sm font-semibold text-navy-800">Mark this property available again?</p>
              <p className="mt-1 text-xs text-slate-600">The red seal is removed and customers can enquire again.</p>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={markAvailable} disabled={busy} className="btn-primary btn-sm">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RotateCcw className="h-4 w-4" aria-hidden="true" />}
                  Yes, mark available
                </button>
                <button type="button" onClick={() => setOpen(false)} disabled={busy} className="btn-outline btn-sm">
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setOpen(true)} className="btn-outline btn-sm" aria-expanded={false}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" /> Mark available again
            </button>
          )
        ) : open ? (
          <form onSubmit={markSold} className="max-w-md space-y-3 rounded-xl border border-coral-500/30 p-3">
            <div className="grid gap-3 sm:grid-cols-[150px_1fr]">
              <div>
                <label className="label" htmlFor={`${formId}-date`}>Sold on</label>
                <input id={`${formId}-date`} type="date" className="input" value={soldOn} max={todayIST()} min="2000-01-01" required onChange={(e) => setSoldOn(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor={`${formId}-note`}>Note (optional)</label>
                <input id={`${formId}-note`} className="input" maxLength={200} placeholder="For example: sold to a private buyer" value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
            </div>
            <div className="flex gap-2">
              <button type="submit" disabled={busy} className="btn-danger btn-sm">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Ban className="h-4 w-4" aria-hidden="true" />}
                Yes, mark as sold out
              </button>
              <button type="button" onClick={() => setOpen(false)} disabled={busy} className="btn-outline btn-sm">
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button type="button" onClick={() => setOpen(true)} className="btn-danger btn-sm" aria-expanded={false}>
            <Ban className="h-4 w-4" aria-hidden="true" /> Mark as SOLD OUT
          </button>
        )}
        {error ? (
          <p className="mt-3 rounded-lg bg-coral-500/10 px-3 py-2 text-xs text-coral-700" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </li>
  );
}

/* ---------- the search box and the results ---------- */
export default function SoldOutSearch() {
  const router = useRouter();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Item[] | null>(null);
  const [total, setTotal] = useState(0);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [soldAt, setSoldAt] = useState<Record<string, string>>({});
  const [reload, setReload] = useState(0);

  const trimmed = query.trim();
  const ready = PROPERTY_ID.test(trimmed.toUpperCase()) || trimmed.length >= 2;

  // Waits until the person stops typing, and drops the answer of any older search.
  useEffect(() => {
    if (!ready) {
      setResults(null);
      setSearching(false);
      setSearchError('');
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchError('');
      try {
        const params = new URLSearchParams({ q: trimmed, status: 'APPROVED', pageSize: '8' });
        const res = await fetch(`/api/ceo/properties?${params.toString()}`, { signal: controller.signal, cache: 'no-store' });
        const json: unknown = await res.json().catch(() => null);
        const body = (json && typeof json === 'object' ? json : {}) as { items?: unknown; total?: unknown; error?: unknown };
        if (!res.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Could not search. Please try again.');
        setResults(Array.isArray(body.items) ? (body.items as Item[]) : []);
        setTotal(Number(body.total) || 0);
      } catch (err) {
        if (controller.signal.aborted) return;
        setResults(null);
        setSearchError(err instanceof Error ? err.message : 'Could not search. Please try again.');
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, ready, reload]);

  function handleChanged(next: Item, at?: string) {
    setResults((prev) => (prev ? prev.map((r) => (r.propertyId === next.propertyId ? next : r)) : prev));
    setSoldAt((prev) => {
      const copy = { ...prev };
      if (at) copy[next.propertyId] = at;
      else delete copy[next.propertyId];
      return copy;
    });
    router.refresh(); // updates the "recently sold" list and the counters on the page
  }

  return (
    <section aria-label="Find a property to mark as sold out">
      <form role="search" className="card p-5" onSubmit={(e) => e.preventDefault()}>
        <label className="label" htmlFor="so-search">Find an approved property</label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            id="so-search"
            type="search"
            className="input pl-11 pr-11"
            placeholder="Property ID (PE-2026-00124), title or place"
            value={query}
            maxLength={60}
            autoComplete="off"
            onChange={(e) => setQuery(e.target.value)}
          />
          {searching ? <Loader2 className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-navy-500" aria-hidden="true" /> : null}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Results appear as you type. Only approved properties can be marked as sold out.
        </p>
      </form>

      <div aria-live="polite" className="mt-4">
        {searchError ? (
          <p className="rounded-xl bg-coral-500/10 px-4 py-3 text-sm text-coral-700" role="alert">
            {searchError}{' '}
            <button type="button" className="font-semibold underline" onClick={() => setReload((n) => n + 1)}>
              Try again
            </button>
          </p>
        ) : null}

        {!ready && !searchError ? <p className="text-center text-sm text-slate-500">Type at least 2 characters, or a full Property ID.</p> : null}

        {ready && results && results.length === 0 && !searching ? (
          <div className="card px-6 py-10 text-center text-sm text-slate-600">
            No approved property matches &ldquo;{trimmed}&rdquo;. Check the Property ID, or try the title or place.
          </div>
        ) : null}

        {results && results.length > 0 ? (
          <>
            <p className="mb-3 text-xs font-semibold text-slate-500">
              Showing {results.length} of {total} {total === 1 ? 'match' : 'matches'}
              {total > results.length ? '. Type more to narrow it down.' : ''}
            </p>
            <ul className="space-y-4">
              {results.map((item) => (
                <ResultRow
                  key={item.propertyId}
                  item={item}
                  soldAt={soldAt[item.propertyId]}
                  onChanged={handleChanged}
                  onStale={() => setReload((n) => n + 1)}
                />
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </section>
  );
}