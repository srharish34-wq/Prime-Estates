'use client';

import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import FormField from '@/components/ui/FormField';
import FormSuccess from '@/components/ui/FormSuccess';
import { cleanPhone, focusFirstError, isEmail, isIndianMobile, postJson, type FieldErrors } from '@/lib/form-utils';

const INTERESTS = [
  { value: 'BUY', label: 'Buying a property' },
  { value: 'SELL', label: 'Selling a property' },
  { value: 'JOINT_VENTURE', label: 'Joint venture' },
  { value: 'OTHER_SERVICE', label: 'Our other service' },
  { value: 'OTHER', label: 'Something else' },
];

interface Values {
  name: string;
  phone: string;
  email: string;
  interest: string;
  message: string;
  website: string; // honeypot
}

const EMPTY: Values = { name: '', phone: '', email: '', interest: 'BUY', message: '', website: '' };

function validate(v: Values): FieldErrors {
  const e: FieldErrors = {};
  if (v.name.trim().length < 2) e.name = 'Please enter your name.';
  if (!isIndianMobile(v.phone)) e.phone = 'Enter a valid 10-digit mobile number.';
  if (v.email.trim() && !isEmail(v.email)) e.email = 'Enter a valid email address.';
  if (v.message.trim().length < 5) e.message = 'Please write a short message.';
  return e;
}

export default function ContactForm() {
  const [values, setValues] = useState<Values>(EMPTY);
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
      focusFirstError(errs, 'ct');
      return;
    }

    setSubmitting(true);
    const result = await postJson('/api/enquiries', {
      source: 'CONTACT',
      name: values.name.trim(),
      phone: cleanPhone(values.phone),
      email: values.email.trim().toLowerCase(),
      interest: values.interest,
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
      focusFirstError(result.fieldErrors, 'ct');
    }
    setServerError(result.error ?? 'Something went wrong. Please try again.');
  }

  if (done) {
    return (
      <FormSuccess
        title="Message sent"
        text="Thank you for contacting Prime Estates. Our team will call or message you soon."
        actionLabel="Send another message"
        onAction={() => {
          setValues(EMPTY);
          setDone(false);
        }}
      />
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="relative space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Your name" htmlFor="ct-name" required error={errors.name}>
          <input id="ct-name" className="input" autoComplete="name" maxLength={80} value={values.name} onChange={(e) => set('name', e.target.value)} />
        </FormField>
        <FormField label="Mobile number" htmlFor="ct-phone" required error={errors.phone}>
          <input id="ct-phone" className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" value={values.phone} onChange={(e) => set('phone', e.target.value)} />
        </FormField>
      </div>
      <FormField label="Email (optional)" htmlFor="ct-email" error={errors.email}>
        <input id="ct-email" className="input" type="email" autoComplete="email" maxLength={120} value={values.email} onChange={(e) => set('email', e.target.value)} />
      </FormField>
      <FormField label="I am interested in" htmlFor="ct-interest">
        <select id="ct-interest" className="input" value={values.interest} onChange={(e) => set('interest', e.target.value)}>
          {INTERESTS.map((i) => (
            <option key={i.value} value={i.value}>{i.label}</option>
          ))}
        </select>
      </FormField>
      <FormField label="Message" htmlFor="ct-message" required error={errors.message}>
        <textarea id="ct-message" className="input min-h-[130px] resize-y" maxLength={1200} value={values.message} onChange={(e) => set('message', e.target.value)} />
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

      <button type="submit" disabled={submitting} className="btn-gold w-full">
        {submitting ? (<><Loader2 className="h-4 w-4 animate-spin" /> Sending...</>) : 'Send message'}
      </button>
    </form>
  );
}