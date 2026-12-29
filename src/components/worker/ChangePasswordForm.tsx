'use client';

import { useState, type FormEvent } from 'react';
import { signOut } from 'next-auth/react';
import { Check, Loader2 } from 'lucide-react';
import FormField from '@/components/ui/FormField';
import PasswordInput from '@/components/ui/PasswordInput';
import { focusFirstError, postJson, type FieldErrors } from '@/lib/form-utils';

const rules = (pw: string) => [
  { ok: pw.length >= 8, label: 'At least 8 characters' },
  { ok: /[A-Za-z]/.test(pw), label: 'A letter' },
  { ok: /\d/.test(pw), label: 'A number' },
];

export default function ChangePasswordForm({ forced = false }: { forced?: boolean }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setServerError('');

    const errs: FieldErrors = {};
    if (!current) errs.current = 'Enter your current password.';
    if (!rules(next).every((r) => r.ok)) errs.next = 'The new password must meet all the rules below.';
    else if (next === current) errs.next = 'The new password must be different from the current one.';
    if (confirm !== next) errs.confirm = 'The two passwords do not match.';
    if (Object.keys(errs).length) {
      setErrors(errs);
      focusFirstError(errs, 'cp');
      return;
    }

    setBusy(true);
    const result = await postJson('/api/worker/profile', { currentPassword: current, newPassword: next });
    if (!result.ok) {
      setBusy(false);
      if (result.fieldErrors) setErrors(result.fieldErrors);
      setServerError(result.error ?? 'Could not change the password.');
      return;
    }

    // Sign out so the next login picks up the updated account (no stale "must change password" flag).
    setDone(true);
    setTimeout(() => signOut({ callbackUrl: '/login' }), 1800);
  }

  if (done) {
    return (
      <div role="status" className="rounded-2xl border border-teal-500/30 bg-teal-500/5 px-6 py-10 text-center">
        <h3 className="font-display text-xl">Password changed</h3>
        <p className="mt-2 text-sm text-slate-600">Signing you out. Please log in again with your new password.</p>
        <Loader2 className="mx-auto mt-4 h-5 w-5 animate-spin text-navy-700" />
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {forced ? (
        <p className="rounded-xl bg-gold-100 px-4 py-3 text-sm text-gold-900" role="alert">
          You are using a temporary password. Please set a new one to continue.
        </p>
      ) : null}

      <FormField label="Current password" htmlFor="cp-current" required error={errors.current}>
        <PasswordInput id="cp-current" autoComplete="current-password" maxLength={72} value={current} onChange={(e) => { setCurrent(e.target.value); setErrors((p) => ({ ...p, current: '' })); }} />
      </FormField>
      <FormField label="New password" htmlFor="cp-next" required error={errors.next}>
        <PasswordInput id="cp-next" autoComplete="new-password" maxLength={72} value={next} onChange={(e) => { setNext(e.target.value); setErrors((p) => ({ ...p, next: '' })); }} />
      </FormField>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Password rules">
        {rules(next).map((r) => (
          <li key={r.label} className={`flex items-center gap-1 ${r.ok ? 'text-teal-600' : 'text-slate-400'}`}>
            <Check className="h-3.5 w-3.5" /> {r.label}
          </li>
        ))}
      </ul>
      <FormField label="Confirm new password" htmlFor="cp-confirm" required error={errors.confirm}>
        <PasswordInput id="cp-confirm" autoComplete="new-password" maxLength={72} value={confirm} onChange={(e) => { setConfirm(e.target.value); setErrors((p) => ({ ...p, confirm: '' })); }} />
      </FormField>

      {serverError ? <p className="rounded-xl bg-coral-500/10 px-4 py-3 text-sm text-coral-600" role="alert">{serverError}</p> : null}

      <button type="submit" disabled={busy} className="btn-primary w-full sm:w-auto">
        {busy ? (<><Loader2 className="h-4 w-4 animate-spin" /> Saving...</>) : 'Change password'}
      </button>
    </form>
  );
}