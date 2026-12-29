'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { signIn } from 'next-auth/react';
import { Check, Loader2 } from 'lucide-react';
import FormField from '@/components/ui/FormField';
import PasswordInput from '@/components/ui/PasswordInput';
import { cleanPhone, focusFirstError, isEmail, isIndianMobile, postJson, type FieldErrors } from '@/lib/form-utils';

interface Values {
  name: string;
  phone: string;
  email: string;
  password: string;
  confirm: string;
  consent: boolean;
}

const EMPTY: Values = { name: '', phone: '', email: '', password: '', confirm: '', consent: false };

const passwordChecks = (pw: string) => [
  { ok: pw.length >= 8, label: 'At least 8 characters' },
  { ok: /[A-Za-z]/.test(pw), label: 'A letter' },
  { ok: /\d/.test(pw), label: 'A number' },
];

function validate(v: Values): FieldErrors {
  const e: FieldErrors = {};
  if (v.name.trim().length < 2) e.name = 'Please enter your full name.';
  if (!isIndianMobile(v.phone)) e.phone = 'Enter a valid 10-digit mobile number.';
  if (!isEmail(v.email)) e.email = 'Enter a valid email address.';
  if (!passwordChecks(v.password).every((c) => c.ok)) e.password = 'Password must meet all the rules below.';
  if (v.confirm !== v.password) e.confirm = 'The two passwords do not match.';
  if (!v.consent) e.consent = 'Please accept the Privacy Policy to continue.';
  return e;
}

export default function SignupForm() {
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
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
      focusFirstError(errs, 'su');
      return;
    }

    setSubmitting(true);
    const email = values.email.trim().toLowerCase();
    const result = await postJson('/api/register', {
      name: values.name.trim(),
      phone: cleanPhone(values.phone),
      email,
      password: values.password,
    });

    if (!result.ok) {
      setSubmitting(false);
      if (result.fieldErrors) {
        setErrors(result.fieldErrors);
        focusFirstError(result.fieldErrors, 'su');
      }
      setServerError(result.error ?? 'Something went wrong. Please try again.');
      return;
    }

    // Account created: sign in straight away.
    try {
      const login = await signIn('credentials', { identifier: email, password: values.password, redirect: false });
      window.location.assign(login && !login.error ? '/' : '/login');
    } catch {
      window.location.assign('/login');
    }
  }

  const checks = passwordChecks(values.password);

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormField label="Full name" htmlFor="su-name" required error={errors.name}>
        <input id="su-name" className="input" autoComplete="name" maxLength={80} value={values.name} onChange={(e) => set('name', e.target.value)} />
      </FormField>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Mobile number" htmlFor="su-phone" required error={errors.phone}>
          <input id="su-phone" className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" value={values.phone} onChange={(e) => set('phone', e.target.value)} />
        </FormField>
        <FormField label="Email" htmlFor="su-email" required error={errors.email}>
          <input id="su-email" className="input" type="email" autoComplete="email" maxLength={120} value={values.email} onChange={(e) => set('email', e.target.value)} />
        </FormField>
      </div>

      <FormField label="Create password" htmlFor="su-password" required error={errors.password}>
        <PasswordInput id="su-password" autoComplete="new-password" maxLength={72} value={values.password} onChange={(e) => set('password', e.target.value)} />
      </FormField>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Password rules">
        {checks.map((c) => (
          <li key={c.label} className={`flex items-center gap-1 ${c.ok ? 'text-teal-600' : 'text-slate-400'}`}>
            <Check className="h-3.5 w-3.5" /> {c.label}
          </li>
        ))}
      </ul>

      <FormField label="Confirm password" htmlFor="su-confirm" required error={errors.confirm}>
        <PasswordInput id="su-confirm" autoComplete="new-password" maxLength={72} value={values.confirm} onChange={(e) => set('confirm', e.target.value)} />
      </FormField>

      <div>
        <label className="flex items-start gap-3 text-sm text-slate-600">
          <input id="su-consent" type="checkbox" className="mt-1 h-4 w-4 rounded border-navy-200 accent-navy-900" checked={values.consent} onChange={(e) => set('consent', e.target.checked)} />
          <span>
            I have read and agree to the{' '}
            <Link href="/privacy" target="_blank" className="font-semibold text-navy-800 underline-offset-4 hover:underline">
              Privacy Policy
            </Link>
            .
          </span>
        </label>
        {errors.consent ? <p className="field-error" role="alert">{errors.consent}</p> : null}
      </div>

      {serverError ? (
        <p className="rounded-xl bg-coral-500/10 px-4 py-3 text-sm text-coral-600" role="alert">{serverError}</p>
      ) : null}

      <button type="submit" disabled={submitting} className="btn-gold w-full">
        {submitting ? (<><Loader2 className="h-4 w-4 animate-spin" /> Creating account...</>) : 'Create account'}
      </button>

      <p className="text-center text-sm text-slate-600">
        Already registered?{' '}
        <Link href="/login" className="font-semibold text-navy-800 underline-offset-4 hover:underline">
          Log in
        </Link>
      </p>
    </form>
  );
}