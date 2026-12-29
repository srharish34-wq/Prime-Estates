'use client';

import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import FormField from '@/components/ui/FormField';
import FormSuccess from '@/components/ui/FormSuccess';
import LocationSelect from '@/components/forms/LocationSelect';
import { cleanPhone, focusFirstError, isEmail, isIndianMobile, postJson, type FieldErrors } from '@/lib/form-utils';

const PROPOSALS = [
  { value: 'LANDOWNER', label: 'I own land and want a joint venture' },
  { value: 'DEVELOPER', label: 'I am a developer looking for land or a partner' },
  { value: 'COMMERCIAL_INDUSTRIAL', label: 'Commercial or industrial project' },
  { value: 'OTHER', label: 'Other' },
];

const UNITS = [
  { value: 'ACRE', label: 'Acres' },
  { value: 'CENT', label: 'Cents' },
  { value: 'GROUND', label: 'Grounds' },
  { value: 'SQFT', label: 'Sq.ft' },
];

interface Values {
  name: string;
  company: string;
  phone: string;
  email: string;
  state: string;
  district: string;
  city: string;
  size: string;
  sizeUnit: string;
  proposalType: string;
  message: string;
  consent: boolean;
  website: string; // honeypot, real visitors never fill this
}

const EMPTY: Values = {
  name: '', company: '', phone: '', email: '', state: '', district: '', city: '',
  size: '', sizeUnit: 'ACRE', proposalType: 'LANDOWNER', message: '', consent: false, website: '',
};

function validate(v: Values): FieldErrors {
  const e: FieldErrors = {};
  if (v.name.trim().length < 2) e.name = 'Please enter your name.';
  if (!isIndianMobile(v.phone)) e.phone = 'Enter a valid 10-digit mobile number.';
  if (v.email.trim() && !isEmail(v.email)) e.email = 'Enter a valid email address.';
  if (!v.state) e.state = 'Please select a state.';
  else if (!v.district) e.district = 'Please select a district.';
  if (v.size.trim() && !(Number(v.size) > 0)) e.size = 'Enter a number greater than zero.';
  if (v.message.trim().length < 10) e.message = 'Please tell us a little about your proposal (at least 10 characters).';
  if (!v.consent) e.consent = 'Please tick the box so we can contact you.';
  return e;
}

export default function JointVentureForm() {
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [serverError, setServerError] = useState('');

  const set = <K extends keyof Values>(key: K, val: Values[K]) => {
    setValues((prev) => ({ ...prev, [key]: val }));
    setErrors((prev) => {
      if (!prev[key as string]) return prev;
      const next = { ...prev };
      delete next[key as string];
      return next;
    });
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setServerError('');

    const errs = validate(values);
    if (Object.keys(errs).length) {
      setErrors(errs);
      focusFirstError(errs, 'jv');
      return;
    }

    setSubmitting(true);
    const result = await postJson('/api/jv-leads', {
      name: values.name.trim(),
      company: values.company.trim(),
      phone: cleanPhone(values.phone),
      email: values.email.trim().toLowerCase(),
      state: values.state,
      district: values.district,
      city: values.city.trim(),
      landSize: values.size.trim() ? Number(values.size) : null,
      landSizeUnit: values.sizeUnit,
      proposalType: values.proposalType,
      message: values.message.trim(),
      website: values.website,
    });
    setSubmitting(false);

    if (result.ok) {
      setDone(true);
      return;
    }
    if (result.fieldErrors) {
      setErrors(result.fieldErrors);
      focusFirstError(result.fieldErrors, 'jv');
    }
    setServerError(result.error ?? 'Something went wrong. Please try again.');
  }

  if (done) {
    return (
      <FormSuccess
        title="Thank you. We have your proposal."
        text="Our team will review the details and contact you on the phone number you gave. You do not need to send it again."
        actionLabel="Send another proposal"
        onAction={() => {
          setValues(EMPTY);
          setErrors({});
          setDone(false);
        }}
      />
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="relative space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Your name" htmlFor="jv-name" required error={errors.name}>
          <input id="jv-name" className="input" autoComplete="name" maxLength={80} value={values.name} onChange={(e) => set('name', e.target.value)} />
        </FormField>
        <FormField label="Company (optional)" htmlFor="jv-company" error={errors.company}>
          <input id="jv-company" className="input" autoComplete="organization" maxLength={100} value={values.company} onChange={(e) => set('company', e.target.value)} />
        </FormField>
        <FormField label="Mobile number" htmlFor="jv-phone" required error={errors.phone}>
          <input id="jv-phone" className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" value={values.phone} onChange={(e) => set('phone', e.target.value)} />
        </FormField>
        <FormField label="Email (optional)" htmlFor="jv-email" error={errors.email}>
          <input id="jv-email" className="input" type="email" autoComplete="email" maxLength={120} value={values.email} onChange={(e) => set('email', e.target.value)} />
        </FormField>
      </div>

      <LocationSelect
        idPrefix="jv"
        required
        showCity
        value={{ state: values.state, district: values.district, city: values.city }}
        errors={{ state: errors.state, district: errors.district, city: errors.city }}
        onChange={(loc) => {
          setValues((p) => ({ ...p, ...loc }));
          setErrors((p) => ({ ...p, state: '', district: '' }));
        }}
      />

      <div className="grid gap-4 sm:grid-cols-[1fr_1fr_1fr]">
        <FormField label="Proposal type" htmlFor="jv-proposalType" className="sm:col-span-1">
          <select id="jv-proposalType" className="input" value={values.proposalType} onChange={(e) => set('proposalType', e.target.value)}>
            {PROPOSALS.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>
        </FormField>
        <FormField label="Land / project size (optional)" htmlFor="jv-size" error={errors.size}>
          <input id="jv-size" className="input" inputMode="decimal" placeholder="e.g. 2.5" value={values.size} onChange={(e) => set('size', e.target.value.replace(/[^\d.]/g, ''))} />
        </FormField>
        <FormField label="Unit" htmlFor="jv-sizeUnit">
          <select id="jv-sizeUnit" className="input" value={values.sizeUnit} onChange={(e) => set('sizeUnit', e.target.value)}>
            {UNITS.map((u) => (
              <option key={u.value} value={u.value}>{u.label}</option>
            ))}
          </select>
        </FormField>
      </div>

      <FormField
        label="Your proposal"
        htmlFor="jv-message"
        required
        error={errors.message}
        hint="Describe the land or project, its location, road access and what you are looking for."
      >
        <textarea id="jv-message" className="input min-h-[120px] resize-y" maxLength={1500} value={values.message} onChange={(e) => set('message', e.target.value)} />
      </FormField>

      {/* Honeypot: hidden from people, bots tend to fill it */}
      <div className="absolute -left-[9999px] h-0 w-0 overflow-hidden" aria-hidden="true">
        <label>
          Website
          <input type="text" tabIndex={-1} autoComplete="off" value={values.website} onChange={(e) => set('website', e.target.value)} />
        </label>
      </div>

      <div>
        <label className="flex items-start gap-3 text-sm text-slate-600">
          <input id="jv-consent" type="checkbox" className="mt-1 h-4 w-4 rounded border-navy-200 accent-navy-900" checked={values.consent} onChange={(e) => set('consent', e.target.checked)} />
          <span>I agree that Prime Estates may contact me about this proposal.</span>
        </label>
        {errors.consent ? <p className="field-error" role="alert">{errors.consent}</p> : null}
      </div>

      {serverError ? (
        <p className="rounded-xl bg-coral-500/10 px-4 py-3 text-sm text-coral-600" role="alert">{serverError}</p>
      ) : null}

      <button type="submit" disabled={submitting} className="btn-gold w-full sm:w-auto">
        {submitting ? (<><Loader2 className="h-4 w-4 animate-spin" /> Sending...</>) : 'Send JV proposal'}
      </button>
    </form>
  );
}