'use client';

import { CheckCircle2 } from 'lucide-react';

interface Props {
  title: string;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

export default function FormSuccess({ title, text, actionLabel, onAction }: Props) {
  return (
    <div role="status" className="rounded-2xl border border-teal-500/30 bg-teal-500/5 px-6 py-12 text-center">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-teal-500/15">
        <CheckCircle2 className="h-8 w-8 text-teal-500" />
      </span>
      <h3 className="mt-5 font-display text-2xl">{title}</h3>
      <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">{text}</p>
      {actionLabel && onAction ? (
        <button type="button" onClick={onAction} className="btn-outline mt-6">
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}