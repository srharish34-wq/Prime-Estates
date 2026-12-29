'use client';

import { useState, type FormEvent } from 'react';
import { Loader2, Star } from 'lucide-react';
import FormField from '@/components/ui/FormField';
import FormSuccess from '@/components/ui/FormSuccess';
import { focusFirstError, postJson, type FieldErrors } from '@/lib/form-utils';

const NOTES = ['Bought a property', 'Sold a property', 'Joint venture', 'Other service'];

interface Values {
  name: string;
  location: string;
  rating: number;
  text: string;
  note: string;
  website: string; // honeypot
}

const EMPTY: Values = { name: '', location: '', rating: 0, text: '', note: '', website: '' };

function validate(v: Values): FieldErrors {
  const e: FieldErrors = {};
  if (v.name.trim().length < 2) e.name = 'Please enter your name.';
  if (v.rating < 1) e.rating = 'Please choose a star rating.';
  if (v.text.trim().length < 20) e.text = 'Please write at least 20 characters.';
  return e;
}

export default function ReviewForm() {
  const [values, setValues] = useState<Values>(EMPTY);
  const [hover, setHover] = useState(0);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [serverError, setServerError] = useState('');

  const set = <K extends keyof Values>(key: K, val: Values[K]) => {
    setValues((p) => ({ ...p, [key]: val }));
    setErrors((p) => {
      if (!p[key as string]) return p;
      const n = { ...p };
      delete n[key as string];
      return n;
    });
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setServerError('');

    const errs = validate(values);
    if (Object.keys(errs).length) {
      setErrors(errs);
      focusFirstError(errs, 'rv');
      return;
    }

    setSubmitting(true);
    const result = await postJson('/api/reviews', {
      name: values.name.trim(),
      location: values.location.trim(),
      rating: values.rating,
      text: values.text.trim(),
      note: values.note,
      website: values.website,
    });
    setSubmitting(false);

    if (result.ok) {
      setDone(true);
      return;
    }
    if (result.fieldErrors) setErrors(result.fieldErrors);
    setServerError(result.error ?? 'Something went wrong. Please try again.');
  }

  if (done) {
    return (
      <FormSuccess
        title="Thank you for your review"
        text="Your review has been sent to our team. It will appear on the website after it is approved."
      />
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="relative space-y-4">
      <div>
        <span className="label">Your rating <span className="text-coral-500">*</span></span>
        <div role="group" aria-label="Your rating" className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              id={n === 1 ? 'rv-rating' : undefined}
              aria-label={`${n} star${n > 1 ? 's' : ''}`}
              aria-pressed={values.rating === n}
              onClick={() => set('rating', n)}
              onMouseEnter={() => setHover(n)}
              onMouseLeave={() => setHover(0)}
              className="rounded p-1 transition hover:scale-110"
            >
              <Star className={`h-8 w-8 ${n <= (hover || values.rating) ? 'fill-gold-500 text-gold-500' : 'fill-transparent text-navy-200'}`} />
            </button>
          ))}
        </div>
        {errors.rating ? <p className="field-error" role="alert">{errors.rating}</p> : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Your name" htmlFor="rv-name" required error={errors.name}>
          <input id="rv-name" className="input" autoComplete="name" maxLength={60} value={values.name} onChange={(e) => set('name', e.target.value)} />
        </FormField>
        <FormField label="City (optional)" htmlFor="rv-location">
          <input id="rv-location" className="input" maxLength={60} value={values.location} onChange={(e) => set('location', e.target.value)} />
        </FormField>
      </div>

      <FormField label="What did you do with us? (optional)" htmlFor="rv-note">
        <select id="rv-note" className="input" value={values.note} onChange={(e) => set('note', e.target.value)}>
          <option value="">Prefer not to say</option>
          {NOTES.map((n) => (
            <option key={n} value={n}>{n}</option>
          ))}
        </select>
      </FormField>

      <FormField label="Your review" htmlFor="rv-text" required error={errors.text} hint={`${values.text.trim().length}/600 characters`}>
        <textarea id="rv-text" className="input min-h-[120px] resize-y" maxLength={600} value={values.text} onChange={(e) => set('text', e.target.value)} />
      </FormField>

      <div className="absolute -left-[9999px] h-0 w-0 overflow-hidden" aria-hidden="true">
        <label>
          Website
          <input type="text" tabIndex={-1} autoComplete="off" value={values.website} onChange={(e) => set('website', e.target.value)} />
        </label>
      </div>

      {serverError ? (
        <p className="rounded-xl bg-coral-500/10 px-4 py-3 text-sm text-coral-600" role="alert">{serverError}</p>
      ) : null}

      <button type="submit" disabled={submitting} className="btn-gold">
        {submitting ? (<><Loader2 className="h-4 w-4 animate-spin" /> Sending...</>) : 'Submit review'}
      </button>
      <p className="text-xs text-slate-500">Reviews are checked by our team before they are shown.</p>
    </form>
  );
}