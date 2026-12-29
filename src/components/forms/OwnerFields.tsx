'use client';

import { Lock } from 'lucide-react';
import FormField from '@/components/ui/FormField';
import type { FieldErrors } from '@/lib/form-utils';

type OwnerKey = 'ownerName' | 'ownerPhone' | 'ownerEmail';

interface Props {
  mode: 'worker' | 'customer';
  values: Record<OwnerKey, string>;
  errors: FieldErrors;
  onChange: (key: OwnerKey, value: string) => void;
  /** Worker mode: owner details were saved earlier and are now hidden. */
  saved?: boolean;
  masked?: string | null;
}

export default function OwnerFields({ mode, values, errors, onChange, saved = false, masked = null }: Props) {
  if (mode === 'customer') {
    return (
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField label="Your name" htmlFor="pf-ownerName" required error={errors.ownerName}>
          <input id="pf-ownerName" className="input" autoComplete="name" maxLength={80} value={values.ownerName} onChange={(e) => onChange('ownerName', e.target.value)} />
        </FormField>
        <FormField label="Mobile number" htmlFor="pf-ownerPhone" required error={errors.ownerPhone}>
          <input id="pf-ownerPhone" className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" value={values.ownerPhone} onChange={(e) => onChange('ownerPhone', e.target.value)} />
        </FormField>
        <FormField label="Email (optional)" htmlFor="pf-ownerEmail" error={errors.ownerEmail}>
          <input id="pf-ownerEmail" className="input" type="email" autoComplete="email" maxLength={120} value={values.ownerEmail} onChange={(e) => onChange('ownerEmail', e.target.value)} />
        </FormField>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-gold-300 bg-gold-50 p-5">
      <div className="flex items-center gap-2 text-sm font-semibold text-gold-800">
        <Lock className="h-4 w-4" /> Private. Only the CEO can see these details.
      </div>
      <p className="mt-1 text-xs text-gold-800/80">
        Once saved, the owner name and phone number are hidden from you. They cannot be viewed again, even by you.
      </p>

      {saved ? (
        <p className="mt-4 rounded-xl bg-white px-4 py-3 text-xs text-slate-600" role="status">
          Owner details are saved and hidden{masked ? <> (phone on file: <strong className="text-navy-900">{masked}</strong>)</> : null}.
          Leave the boxes empty to keep them, or type new details to replace them.
        </p>
      ) : null}

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <FormField label="Owner name" htmlFor="pf-ownerName" required={!saved} error={errors.ownerName}>
          <input id="pf-ownerName" className="input bg-white" autoComplete="off" maxLength={80} placeholder={saved ? 'Saved (hidden)' : ''} value={values.ownerName} onChange={(e) => onChange('ownerName', e.target.value)} />
        </FormField>
        <FormField label="Owner mobile number" htmlFor="pf-ownerPhone" required={!saved} error={errors.ownerPhone}>
          <input id="pf-ownerPhone" className="input bg-white" type="tel" inputMode="tel" autoComplete="off" placeholder={saved ? 'Saved (hidden)' : '98765 43210'} value={values.ownerPhone} onChange={(e) => onChange('ownerPhone', e.target.value)} />
        </FormField>
      </div>
    </div>
  );
}