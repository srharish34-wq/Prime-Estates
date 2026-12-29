'use client';

import { useEffect, useState } from 'react';
import FormField from '@/components/ui/FormField';

export interface LocationValue {
  state: string;
  district: string;
  city: string;
}

interface Props {
  value: LocationValue;
  onChange: (v: LocationValue) => void;
  /** Show the city / locality box too. */
  showCity?: boolean;
  required?: boolean;
  errors?: Partial<Record<keyof LocationValue, string>>;
  /** Field ids become `${idPrefix}-state`, `${idPrefix}-district` and `${idPrefix}-city`. */
  idPrefix?: string;
}

const OTHER = '__other__';
const cache = new Map<string, string[]>();

async function fetchList(query: string): Promise<string[]> {
  const hit = cache.get(query);
  if (hit) return hit;
  const res = await fetch(`/api/locations?${query}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { items?: unknown };
  const items = Array.isArray(data.items) ? data.items.filter((x): x is string => typeof x === 'string') : [];
  cache.set(query, items);
  return items;
}

/** The list plus the saved value, so a saved choice never disappears from its own dropdown. */
const withCurrent = (items: string[], current: string) => (current && !items.includes(current) ? [current, ...items] : items);

export default function LocationSelect({
  value,
  onChange,
  showCity = false,
  required = false,
  errors = {},
  idPrefix = 'loc',
}: Props) {
  const [states, setStates] = useState<string[]>([]);
  const [districts, setDistricts] = useState<string[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [loadingStates, setLoadingStates] = useState(false);
  const [loadingDistricts, setLoadingDistricts] = useState(false);
  /** The "state|district" that `cities` belongs to. Until it matches, the city list is not ready. */
  const [citiesFor, setCitiesFor] = useState('');
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [otherCity, setOtherCity] = useState(false);

  /* states */
  useEffect(() => {
    let live = true;
    setLoadingStates(true);
    fetchList('level=states')
      .then((list) => {
        if (live) {
          setStates(list);
          setFailed(false);
        }
      })
      .catch(() => {
        if (live) setFailed(true);
      })
      .finally(() => {
        if (live) setLoadingStates(false);
      });
    return () => {
      live = false;
    };
  }, [retry]);

  /* districts of the chosen state */
  useEffect(() => {
    if (!value.state) {
      setDistricts([]);
      return;
    }
    let live = true;
    setLoadingDistricts(true);
    fetchList(`level=districts&state=${encodeURIComponent(value.state)}`)
      .then((list) => {
        if (live) setDistricts(list);
      })
      .catch(() => {
        if (live) setFailed(true);
      })
      .finally(() => {
        if (live) setLoadingDistricts(false);
      });
    return () => {
      live = false;
    };
  }, [value.state, retry]);

  /* cities of the chosen district */
  const cityKey = `${value.state}|${value.district}`;
  useEffect(() => {
    if (!showCity || !value.state || !value.district) {
      setCities([]);
      setCitiesFor('');
      return;
    }
    let live = true;
    setCitiesFor(''); // not ready until this district's list has arrived
    fetchList(`level=cities&state=${encodeURIComponent(value.state)}&district=${encodeURIComponent(value.district)}`)
      .then((list) => {
        if (live) setCities(list);
      })
      .catch(() => {
        if (live) setCities([]); // a failed list falls back to a typed city name
      })
      .finally(() => {
        if (live) setCitiesFor(`${value.state}|${value.district}`);
      });
    return () => {
      live = false;
    };
  }, [showCity, value.state, value.district, retry]);

  const pickState = (state: string) => {
    setOtherCity(false);
    onChange({ state, district: '', city: '' });
  };
  const pickDistrict = (district: string) => {
    setOtherCity(false);
    onChange({ ...value, district, city: '' });
  };
  const pickCity = (city: string) => {
    if (city === OTHER) {
      setOtherCity(true);
      onChange({ ...value, city: '' });
    } else {
      setOtherCity(false);
      onChange({ ...value, city });
    }
  };

  const cityReady = citiesFor === cityKey;
  // Type the city when the list is empty, when "Other" was chosen, or when a saved city is not in the list.
  const cityIsText = otherCity || cities.length === 0 || (value.city !== '' && !cities.includes(value.city));

  return (
    <div>
      {failed ? (
        <p className="mb-3 rounded-lg bg-coral-500/10 px-3 py-2 text-xs text-coral-600" role="alert">
          Could not load the location list.{' '}
          <button type="button" className="font-semibold underline" onClick={() => setRetry((n) => n + 1)}>
            Try again
          </button>
        </p>
      ) : null}

      <div className={`grid gap-4 ${showCity ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        <FormField label="State" htmlFor={`${idPrefix}-state`} required={required} error={errors.state}>
          <select
            id={`${idPrefix}-state`}
            className="input"
            value={value.state}
            onChange={(e) => pickState(e.target.value)}
            disabled={loadingStates}
          >
            <option value="">{loadingStates ? 'Loading...' : 'Select state'}</option>
            {withCurrent(states, value.state).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </FormField>

        <FormField label="District" htmlFor={`${idPrefix}-district`} required={required} error={errors.district}>
          <select
            id={`${idPrefix}-district`}
            className="input"
            value={value.district}
            onChange={(e) => pickDistrict(e.target.value)}
            disabled={!value.state || loadingDistricts}
          >
            <option value="">{loadingDistricts ? 'Loading...' : value.state ? 'Select district' : 'Select state first'}</option>
            {withCurrent(districts, value.district).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </FormField>

        {showCity ? (
          <FormField label="City / locality" htmlFor={`${idPrefix}-city`} error={errors.city}>
            {!value.district ? (
              <select id={`${idPrefix}-city`} className="input" disabled>
                <option>Select district first</option>
              </select>
            ) : !cityReady ? (
              <select id={`${idPrefix}-city`} className="input" disabled>
                <option>Loading...</option>
              </select>
            ) : cityIsText ? (
              <input
                id={`${idPrefix}-city`}
                className="input"
                value={value.city}
                maxLength={80}
                placeholder="Type city or locality"
                onChange={(e) => onChange({ ...value, city: e.target.value })}
              />
            ) : (
              <select id={`${idPrefix}-city`} className="input" value={value.city} onChange={(e) => pickCity(e.target.value)}>
                <option value="">Select city</option>
                {cities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                <option value={OTHER}>Other (type city name)</option>
              </select>
            )}
          </FormField>
        ) : null}
      </div>
    </div>
  );
}