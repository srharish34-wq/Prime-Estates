'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import FormField from '@/components/ui/FormField';
import FormSuccess from '@/components/ui/FormSuccess';
import { cleanPhone, focusFirstError, isEmail, isIndianMobile, postJson, type FieldErrors } from '@/lib/form-utils';

interface Props {
  propertyId: string;
  propertyTitle: string;
}

interface Values {
  name: string;
  phone: string;
  email: string;
  message: string;
  website: string; // honeypot: a real visitor never sees or fills this
}

const EMPTY: Values = { name: '', phone: '', email: '', message: '', website: '' };

function validate(v: Values): FieldErrors {
  const e: FieldErrors = {};
  if (v.name.trim().length < 2) e.name = 'Please enter your name.';
  if (!isIndianMobile(v.phone)) e.phone = 'Enter a valid 10-digit mobile number.';
  if (v.email.trim() && !isEmail(v.email)) e.email = 'Enter a valid email address.';
  return e;
}

export default function EnquiryForm({ propertyId, propertyTitle }: Props) {
  const router = useRouter();
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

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
      focusFirstError(errs, 'enq');
      return;
    }

    setSubmitting(true);
    const result = await postJson('/api/enquiries', {
      propertyId,
      name: values.name.trim(),
      phone: cleanPhone(values.phone),
      email: values.email.trim().toLowerCase(),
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
      focusFirstError(result.fieldErrors, 'enq');
    }
    setServerError(result.error ?? 'Something went wrong. Please try again.');

    // 404 = taken down, 409 = sold out. Refresh so the page shows its real, current state.
    if (result.status === 404 || result.status === 409) router.refresh();
  }

  if (done) {
    return (
      <FormSuccess
        title="Enquiry sent"
        text={`Thank you. Our team will contact you soon about "${propertyTitle}". You do not need to send it again.`}
        actionLabel="Send another enquiry"
        onAction={() => {
          setValues(EMPTY);
          setErrors({});
          setDone(false);
        }}
      />
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="relative space-y-4">
      <FormField label="Your name" htmlFor="enq-name" required error={errors.name}>
        <input id="enq-name" className="input" autoComplete="name" maxLength={80} value={values.name} onChange={(e) => set('name', e.target.value)} />
      </FormField>

      <FormField label="Mobile number" htmlFor="enq-phone" required error={errors.phone}>
        <input
          id="enq-phone"
          className="input"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="98765 43210"
          value={values.phone}
          onChange={(e) => set('phone', e.target.value)}
        />
      </FormField>

      <FormField label="Email (optional)" htmlFor="enq-email" error={errors.email}>
        <input id="enq-email" className="input" type="email" autoComplete="email" maxLength={120} value={values.email} onChange={(e) => set('email', e.target.value)} />
      </FormField>

      <FormField label="Message (optional)" htmlFor="enq-message" error={errors.message}>
        <textarea
          id="enq-message"
          className="input min-h-[96px] resize-y"
          maxLength={1200}
          placeholder={`I am interested in ${propertyTitle}.`}
          value={values.message}
          onChange={(e) => set('message', e.target.value)}
        />
      </FormField>

      {/* Hidden trap field. People never fill it, bots usually do. */}
      <div className="absolute -left-[9999px] h-0 w-0 overflow-hidden" aria-hidden="true">
        <label>
          Website
          <input type="text" tabIndex={-1} autoComplete="off" value={values.website} onChange={(e) => set('website', e.target.value)} />
        </label>
      </div>

      {errors.propertyId ? <p className="field-error" role="alert">{errors.propertyId}</p> : null}
      {serverError ? (
        <p className="rounded-xl bg-coral-500/10 px-4 py-3 text-sm text-coral-600" role="alert">
          {serverError}
        </p>
      ) : null}

      <button type="submit" disabled={submitting} className="btn-gold w-full">
        {submitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Sending...
          </>
        ) : (
          'Send enquiry'
        )}
      </button>
      <p className="text-center text-xs text-slate-500">We use your number only to contact you about this property.</p>
    </form>
  );
}