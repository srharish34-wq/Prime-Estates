'use client';

import { useEffect, useState, useTransition, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2, Search } from 'lucide-react';
import { CATEGORY_OPTIONS, SUBTYPES, type CategoryKey } from '@/lib/constants';
import { formatPrice } from '@/lib/format';

/**
 * The search box under the home page slider.
 * State loads its districts (from /api/locations), category loads its property types,
 * and "Search" opens /buy with the chosen filters in the address, which the Buy page already understands.
 */

const BUDGETS = [
  { label: 'Any budget', min: 0, max: 0 },
  { label: `Under ${formatPrice(2_500_000)}`, min: 0, max: 2_500_000 },
  { label: `${formatPrice(2_500_000)} to ${formatPrice(5_000_000)}`, min: 2_500_000, max: 5_000_000 },
  { label: `${formatPrice(5_000_000)} to ${formatPrice(10_000_000)}`, min: 5_000_000, max: 10_000_000 },
  { label: `${formatPrice(10_000_000)} to ${formatPrice(20_000_000)}`, min: 10_000_000, max: 20_000_000 },
  { label: `${formatPrice(20_000_000)} to ${formatPrice(50_000_000)}`, min: 20_000_000, max: 50_000_000 },
  { label: `Above ${formatPrice(50_000_000)}`, min: 50_000_000, max: 0 },
];

const cache = new Map<string, string[]>();

/** Loads one list from /api/locations. Pass null to clear it. Never throws. */
function useLocationList(query: string | null, retry: number) {
  const [items, setItems] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!query) {
      setItems([]);
      setLoading(false);
      setFailed(false);
      return;
    }
    const hit = cache.get(query);
    if (hit) {
      setItems(hit);
      setLoading(false);
      setFailed(false);
      return;
    }

    let live = true;
    setLoading(true);
    setFailed(false);
    fetch(`/api/locations?${query}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<{ items?: unknown }>;
      })
      .then((data) => {
        const list = Array.isArray(data.items) ? data.items.filter((x): x is string => typeof x === 'string') : [];
        cache.set(query, list);
        if (live) setItems(list);
      })
      .catch(() => {
        if (live) setFailed(true);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [query, retry]);

  return { items, loading, failed };
}

export default function SearchPanel() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const [state, setState] = useState('');
  const [district, setDistrict] = useState('');
  const [category, setCategory] = useState<CategoryKey | ''>('');
  const [subtype, setSubtype] = useState('');
  const [budget, setBudget] = useState(0);
  const [retry, setRetry] = useState(0);

  const states = useLocationList('level=states', retry);
  const districts = useLocationList(state ? `level=districts&state=${encodeURIComponent(state)}` : null, retry);
  const subtypes = category ? SUBTYPES[category] : [];
  const listFailed = states.failed || districts.failed;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;

    const p = new URLSearchParams();
    if (state) p.set('state', state);
    if (district) p.set('district', district);
    if (category) p.set('category', category);
    if (subtype) p.set('subtype', subtype);
    const range = BUDGETS[budget];
    if (range?.min) p.set('minPrice', String(range.min));
    if (range?.max) p.set('maxPrice', String(range.max));

    const qs = p.toString();
    startTransition(() => router.push(qs ? `/buy?${qs}` : '/buy'));
  }

  return (
    <div className="card rounded-3xl p-5 shadow-premium sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-4">
        <p className="font-display text-lg font-semibold text-navy-900">Find your property</p>
        <Link href="/buy" className="text-xs font-semibold text-navy-800 underline-offset-4 hover:underline">
          Browse all
        </Link>
      </div>

      {listFailed ? (
        <p className="mb-4 rounded-lg bg-coral-500/10 px-3 py-2 text-xs text-coral-600" role="alert">
          Could not load the location list.{' '}
          <button type="button" className="font-semibold underline" onClick={() => setRetry((n) => n + 1)}>
            Try again
          </button>
        </p>
      ) : null}

      <form onSubmit={onSubmit} role="search" aria-label="Search properties" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[repeat(5,minmax(0,1fr))_auto] lg:items-end">
        <div>
          <label htmlFor="sp-state" className="label">State</label>
          <select
            id="sp-state"
            className="input"
            value={state}
            disabled={states.loading}
            onChange={(e) => {
              setState(e.target.value);
              setDistrict('');
            }}
          >
            <option value="">{states.loading ? 'Loading...' : 'All states'}</option>
            {states.items.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="sp-district" className="label">District</label>
          <select
            id="sp-district"
            className="input"
            value={district}
            disabled={!state || districts.loading}
            onChange={(e) => setDistrict(e.target.value)}
          >
            <option value="">{districts.loading ? 'Loading...' : state ? 'All districts' : 'Select state first'}</option>
            {districts.items.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="sp-category" className="label">Category</label>
          <select
            id="sp-category"
            className="input"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value as CategoryKey | '');
              setSubtype('');
            }}
          >
            <option value="">All categories</option>
            {CATEGORY_OPTIONS.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="sp-subtype" className="label">Property type</label>
          <select id="sp-subtype" className="input" value={subtype} disabled={!category} onChange={(e) => setSubtype(e.target.value)}>
            <option value="">{category ? 'All types' : 'Select category first'}</option>
            {subtypes.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="sp-budget" className="label">Budget</label>
          <select id="sp-budget" className="input" value={budget} onChange={(e) => setBudget(Number(e.target.value))}>
            {BUDGETS.map((b, i) => (
              <option key={b.label} value={i}>{b.label}</option>
            ))}
          </select>
        </div>

        <button type="submit" disabled={pending} className="btn-gold w-full sm:col-span-2 lg:col-span-1 lg:w-auto">
          {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Search className="h-4 w-4" aria-hidden="true" />}
          Search
        </button>
      </form>
    </div>
  );
}