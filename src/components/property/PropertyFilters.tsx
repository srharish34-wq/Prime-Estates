'use client';

import { useEffect, useMemo, useState, useTransition, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowDownUp, Loader2, RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { cn } from '@/components/ui/button';
import { AREA_UNIT_OPTIONS, CATEGORY_OPTIONS, SUBTYPES, hasBedrooms, type CategoryKey } from '@/lib/constants';
import { formatPrice } from '@/lib/format';
import type { Availability, PropertyFilters as Filters, SortKey } from '@/types';

/* ---------- location lists (State > District > City) ---------- */
const listCache = new Map<string, string[]>();

/** Loads one list from /api/locations. Pass null to clear it. Never throws. */
function useList(query: string | null, retry: number) {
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
    const hit = listCache.get(query);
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
        listCache.set(query, list);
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

/** The list plus the current value, so a saved choice never disappears from its own dropdown. */
const withCurrent = (items: string[], current: string) => (current && !items.includes(current) ? [current, ...items] : items);

/* ---------- the form's values ---------- */
interface Values {
  q: string;
  state: string;
  district: string;
  city: string;
  category: CategoryKey | '';
  subtype: string;
  listingType: '' | 'SALE' | 'RENT';
  minPrice: string;
  maxPrice: string;
  minArea: string;
  maxArea: string;
  areaUnit: string;
  bedrooms: string;
  availability: Availability;
}

const str = (n: number | undefined) => (n === undefined ? '' : String(n));

function fromFilters(f: Filters): Values {
  return {
    q: f.q ?? '',
    state: f.state ?? '',
    district: f.district ?? '',
    city: f.city ?? '',
    category: f.category ?? '',
    subtype: f.subtype ?? '',
    listingType: f.listingType ?? '',
    minPrice: str(f.minPrice),
    maxPrice: str(f.maxPrice),
    minArea: str(f.minArea),
    maxArea: str(f.maxArea),
    areaUnit: f.areaUnit ?? 'SQFT',
    bedrooms: str(f.bedrooms),
    availability: f.availability ?? 'all',
  };
}

function countActive(v: Values): number {
  const area = v.minArea || v.maxArea ? 1 : 0;
  const list = [v.q, v.state, v.district, v.city, v.category, v.subtype, v.listingType, v.minPrice, v.maxPrice, v.bedrooms];
  return list.filter(Boolean).length + area + (v.availability !== 'all' ? 1 : 0);
}

const PRICE_STEPS = [1_000_000, 2_500_000, 5_000_000, 7_500_000, 10_000_000, 20_000_000, 50_000_000, 100_000_000];

function priceOptions(current: string): number[] {
  const set = new Set(PRICE_STEPS);
  const n = Number(current);
  if (Number.isFinite(n) && n > 0) set.add(n);
  return Array.from(set).sort((a, b) => a - b);
}

const BEDROOMS = ['', '1', '2', '3', '4'];

const digitsOnly = (v: string) => v.replace(/[^\d.]/g, '').slice(0, 12);

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <fieldset>
      <legend className="label">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o.value || 'any'}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              'rounded-full border px-3.5 py-1.5 text-xs font-semibold transition',
              value === o.value ? 'border-navy-900 bg-navy-900 text-white' : 'border-navy-200 bg-white text-navy-800 hover:border-navy-400',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/* ---------- the filter sidebar ---------- */
export default function PropertyFilters({ initial }: { initial: Filters }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();

  const sig = JSON.stringify(initial);
  const [values, setValues] = useState<Values>(() => fromFilters(initial));
  const [errors, setErrors] = useState<{ price?: string; area?: string }>({});
  const [mobileOpen, setMobileOpen] = useState(false);
  const [retry, setRetry] = useState(0);

  // When the page address changes (a removed chip, Back button), the form follows it.
  useEffect(() => {
    setValues(fromFilters(JSON.parse(sig) as Filters));
    setErrors({});
  }, [sig]);

  const applied = useMemo(() => countActive(fromFilters(JSON.parse(sig) as Filters)), [sig]);

  const states = useList('level=states', retry);
  const districts = useList(values.state ? `level=districts&state=${encodeURIComponent(values.state)}` : null, retry);
  const cities = useList(
    values.state && values.district ? `level=cities&state=${encodeURIComponent(values.state)}&district=${encodeURIComponent(values.district)}` : null,
    retry,
  );
  const listFailed = states.failed || districts.failed;

  const subtypes = values.category ? SUBTYPES[values.category] : [];
  const showBedrooms = !!values.category && hasBedrooms(values.category, values.subtype);
  const cityOptions = withCurrent(cities.items, values.city);

  const set = <K extends keyof Values>(key: K, val: Values[K]) => setValues((p) => ({ ...p, [key]: val }));

  function buildUrl(v: Values): string {
    const p = new URLSearchParams();
    // The sort order is kept when filters change.
    const sort = searchParams?.get('sort');
    if (sort) p.set('sort', sort);

    if (v.q.trim()) p.set('q', v.q.trim());
    if (v.state) p.set('state', v.state);
    if (v.district) p.set('district', v.district);
    if (v.city) p.set('city', v.city);
    if (v.category) p.set('category', v.category);
    if (v.subtype) p.set('subtype', v.subtype);
    if (v.listingType) p.set('listingType', v.listingType);
    if (v.minPrice) p.set('minPrice', v.minPrice);
    if (v.maxPrice) p.set('maxPrice', v.maxPrice);
    if (v.minArea) p.set('minArea', v.minArea);
    if (v.maxArea) p.set('maxArea', v.maxArea);
    if ((v.minArea || v.maxArea) && v.areaUnit) p.set('areaUnit', v.areaUnit);
    if (v.category && hasBedrooms(v.category, v.subtype) && v.bedrooms) p.set('bedrooms', v.bedrooms);
    if (v.availability !== 'all') p.set('availability', v.availability);

    const qs = p.toString();
    return qs ? `/buy?${qs}` : '/buy';
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;

    const next: { price?: string; area?: string } = {};
    if (values.minPrice && values.maxPrice && Number(values.minPrice) > Number(values.maxPrice)) {
      next.price = 'The lowest price is higher than the highest price.';
    }
    if (values.minArea && values.maxArea && Number(values.minArea) > Number(values.maxArea)) {
      next.area = 'The smallest area is bigger than the largest area.';
    }
    setErrors(next);
    if (next.price || next.area) return;

    startTransition(() => {
      router.push(buildUrl(values));
      setMobileOpen(false);
    });
  }

  function onClear() {
    const empty = fromFilters({});
    setValues(empty);
    setErrors({});
    startTransition(() => {
      router.push(buildUrl(empty));
      setMobileOpen(false);
    });
  }

  return (
    <div className="lg:sticky lg:top-28">
      {/* Phones: the filters fold into one button */}
      <button
        type="button"
        onClick={() => setMobileOpen((o) => !o)}
        aria-expanded={mobileOpen}
        aria-controls="property-filters"
        className="btn-outline w-full justify-between lg:hidden"
      >
        <span className="inline-flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" /> Filters
        </span>
        {applied > 0 ? <span className="rounded-full bg-gold-500 px-2 py-0.5 text-[11px] font-bold text-navy-950">{applied}</span> : null}
      </button>

      <form
        id="property-filters"
        onSubmit={onSubmit}
        role="search"
        aria-label="Filter properties"
        className={cn('card space-y-5 p-5 lg:max-h-[calc(100vh-8rem)] lg:overflow-y-auto', mobileOpen ? 'mt-3 block' : 'hidden lg:block')}
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg">Filter properties</h2>
          {applied > 0 ? (
            <button type="button" onClick={onClear} className="inline-flex items-center gap-1 text-xs font-semibold text-coral-600 hover:underline">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Reset
            </button>
          ) : null}
        </div>

        {listFailed ? (
          <p className="rounded-lg bg-coral-500/10 px-3 py-2 text-xs text-coral-600" role="alert">
            Could not load the location list.{' '}
            <button type="button" className="font-semibold underline" onClick={() => setRetry((n) => n + 1)}>
              Try again
            </button>
          </p>
        ) : null}

        <div>
          <label htmlFor="pfl-q" className="label">Search</label>
          <input
            id="pfl-q"
            className="input"
            maxLength={60}
            placeholder="Title, place or property ID"
            value={values.q}
            onChange={(e) => set('q', e.target.value)}
          />
        </div>

        {/* Location */}
        <div className="space-y-3">
          <div>
            <label htmlFor="pfl-state" className="label">State</label>
            <select
              id="pfl-state"
              className="input"
              value={values.state}
              disabled={states.loading}
              onChange={(e) => setValues((p) => ({ ...p, state: e.target.value, district: '', city: '' }))}
            >
              <option value="">{states.loading ? 'Loading...' : 'All states'}</option>
              {withCurrent(states.items, values.state).map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="pfl-district" className="label">District</label>
            <select
              id="pfl-district"
              className="input"
              value={values.district}
              disabled={!values.state || districts.loading}
              onChange={(e) => setValues((p) => ({ ...p, district: e.target.value, city: '' }))}
            >
              <option value="">{districts.loading ? 'Loading...' : values.state ? 'All districts' : 'Select state first'}</option>
              {withCurrent(districts.items, values.district).map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>

          {values.district && (cities.loading || cityOptions.length > 0) ? (
            <div>
              <label htmlFor="pfl-city" className="label">City / locality</label>
              <select id="pfl-city" className="input" value={values.city} disabled={cities.loading} onChange={(e) => set('city', e.target.value)}>
                <option value="">{cities.loading ? 'Loading...' : 'All cities'}</option>
                {cityOptions.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          ) : null}
        </div>

        {/* Type */}
        <div className="space-y-3">
          <div>
            <label htmlFor="pfl-category" className="label">Category</label>
            <select
              id="pfl-category"
              className="input"
              value={values.category}
              onChange={(e) => setValues((p) => ({ ...p, category: e.target.value as CategoryKey | '', subtype: '', bedrooms: '' }))}
            >
              <option value="">All categories</option>
              {CATEGORY_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="pfl-subtype" className="label">Property type</label>
            <select
              id="pfl-subtype"
              className="input"
              value={values.subtype}
              disabled={!values.category}
              onChange={(e) => setValues((p) => ({ ...p, subtype: e.target.value, bedrooms: '' }))}
            >
              <option value="">{values.category ? 'All types' : 'Select category first'}</option>
              {subtypes.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>
        </div>

        <Segmented
          label="Looking to"
          value={values.listingType}
          onChange={(v) => set('listingType', v)}
          options={[
            { value: '', label: 'Buy or rent' },
            { value: 'SALE', label: 'Buy' },
            { value: 'RENT', label: 'Rent' },
          ]}
        />

        {/* Budget */}
        <fieldset>
          <legend className="label">Budget</legend>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pfl-minprice" className="sr-only">Lowest price</label>
              <select id="pfl-minprice" className="input" value={values.minPrice} onChange={(e) => { set('minPrice', e.target.value); setErrors((p) => ({ ...p, price: undefined })); }}>
                <option value="">No minimum</option>
                {priceOptions(values.minPrice).map((n) => (
                  <option key={n} value={n}>{formatPrice(n)}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="pfl-maxprice" className="sr-only">Highest price</label>
              <select id="pfl-maxprice" className="input" value={values.maxPrice} onChange={(e) => { set('maxPrice', e.target.value); setErrors((p) => ({ ...p, price: undefined })); }}>
                <option value="">No maximum</option>
                {priceOptions(values.maxPrice).map((n) => (
                  <option key={n} value={n}>{formatPrice(n)}</option>
                ))}
              </select>
            </div>
          </div>
          {errors.price ? <p className="field-error" role="alert">{errors.price}</p> : null}
        </fieldset>

        {/* Area */}
        <fieldset>
          <legend className="label">Area</legend>
          <div className="grid grid-cols-[1fr_1fr] gap-3">
            <div>
              <label htmlFor="pfl-minarea" className="sr-only">Smallest area</label>
              <input id="pfl-minarea" className="input" inputMode="decimal" placeholder="Min" value={values.minArea} onChange={(e) => { set('minArea', digitsOnly(e.target.value)); setErrors((p) => ({ ...p, area: undefined })); }} />
            </div>
            <div>
              <label htmlFor="pfl-maxarea" className="sr-only">Largest area</label>
              <input id="pfl-maxarea" className="input" inputMode="decimal" placeholder="Max" value={values.maxArea} onChange={(e) => { set('maxArea', digitsOnly(e.target.value)); setErrors((p) => ({ ...p, area: undefined })); }} />
            </div>
          </div>
          <div className="mt-3">
            <label htmlFor="pfl-areaunit" className="sr-only">Area unit</label>
            <select id="pfl-areaunit" className="input" value={values.areaUnit} onChange={(e) => set('areaUnit', e.target.value)}>
              {AREA_UNIT_OPTIONS.map((u) => (
                <option key={u.value} value={u.value}>{u.label}</option>
              ))}
            </select>
          </div>
          {errors.area ? <p className="field-error" role="alert">{errors.area}</p> : null}
        </fieldset>

        {showBedrooms ? (
          <Segmented
            label="Bedrooms"
            value={values.bedrooms}
            onChange={(v) => set('bedrooms', v)}
            options={BEDROOMS.map((b) => ({ value: b, label: b ? `${b}+` : 'Any' }))}
          />
        ) : null}

        <Segmented
          label="Availability"
          value={values.availability}
          onChange={(v) => set('availability', v)}
          options={[
            { value: 'all', label: 'All' },
            { value: 'available', label: 'Available' },
            { value: 'sold', label: 'Sold out' },
          ]}
        />

        <button type="submit" disabled={pending} className="btn-gold w-full">
          {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Search className="h-4 w-4" aria-hidden="true" />}
          Show properties
        </button>
      </form>
    </div>
  );
}

/* ---------- the sort menu above the results ---------- */
const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'area_desc', label: 'Area: largest first' },
];

export function SortSelect({ value }: { value: SortKey }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [local, setLocal] = useState<SortKey>(value);

  useEffect(() => setLocal(value), [value]);

  function onChange(next: SortKey) {
    setLocal(next);
    const p = new URLSearchParams(searchParams?.toString() ?? '');
    if (next === 'newest') p.delete('sort');
    else p.set('sort', next);
    p.delete('page'); // a new order starts at the first page
    const qs = p.toString();
    startTransition(() => router.push(qs ? `/buy?${qs}` : '/buy'));
  }

  return (
    <div className="flex items-center gap-2">
      <label htmlFor="sort-by" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
        {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ArrowDownUp className="h-4 w-4" aria-hidden="true" />}
        <span className="hidden sm:inline">Sort by</span>
        <span className="sr-only sm:hidden">Sort by</span>
      </label>
      <select id="sort-by" className="input w-auto py-2 pr-9 text-xs font-semibold" value={local} onChange={(e) => onChange(e.target.value as SortKey)}>
        {SORT_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  );
}