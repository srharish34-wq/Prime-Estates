'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { getSession, signIn } from 'next-auth/react';
import { Loader2 } from 'lucide-react';
import FormField from '@/components/ui/FormField';
import PasswordInput from '@/components/ui/PasswordInput';
import { cleanPhone, destinationFor, isEmail, safeCallbackUrl } from '@/lib/form-utils';

const MESSAGES: Record<string, string> = {
  CredentialsSignin: 'Incorrect email, mobile number or password.',
  RATE_LIMITED: 'Too many attempts. Please wait a few minutes and try again.',
  ACCOUNT_DISABLED: 'This account has been disabled. Please contact Prime Estates.',
};

export default function LoginForm({ callbackUrl = '' }: { callbackUrl?: string }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError('');

    const raw = identifier.trim();
    if (!raw || !password) {
      setError('Please enter your email or mobile number and your password.');
      return;
    }

    // Email is lower-cased; mobile numbers are reduced to 10 digits.
    const id = isEmail(raw) ? raw.toLowerCase() : cleanPhone(raw);

    setSubmitting(true);
    try {
      const result = await signIn('credentials', { identifier: id, password, redirect: false });
      if (!result || result.error) {
        setError(MESSAGES[result?.error ?? ''] ?? MESSAGES.CredentialsSignin);
        setSubmitting(false);
        return;
      }
      const session = await getSession();
      const target = destinationFor(session?.user?.role, safeCallbackUrl(callbackUrl));
      // Full page load so the new sign-in cookie is used for every request.
      window.location.assign(target);
    } catch {
      setError('Could not sign you in. Please check your connection and try again.');
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <FormField label="Email or mobile number" htmlFor="login-identifier">
        <input
          id="login-identifier"
          className="input"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
        />
      </FormField>

      <FormField label="Password" htmlFor="login-password">
        <PasswordInput
          id="login-password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </FormField>

      {error ? (
        <p className="rounded-xl bg-coral-500/10 px-4 py-3 text-sm text-coral-600" role="alert">
          {error}
        </p>
      ) : null}

      <button type="submit" disabled={submitting} className="btn-primary w-full">
        {submitting ? (<><Loader2 className="h-4 w-4 animate-spin" /> Signing in...</>) : 'Log in'}
      </button>

      <p className="text-center text-sm text-slate-600">
        New customer?{' '}
        <Link href="/signup" className="font-semibold text-navy-800 underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </form>
  );
}