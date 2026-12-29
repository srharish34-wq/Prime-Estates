// src/app/worker/error.tsx
'use client';

import { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';

export default function WorkerError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[worker portal]', error);
  }, [error]);

  return (
    <div className="card mx-auto mt-10 max-w-lg p-10 text-center">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-coral-500/10">
        <AlertTriangle className="h-7 w-7 text-coral-600" />
      </span>
      <h2 className="mt-5 font-display text-2xl">Something went wrong</h2>
      <p className="mt-2 text-sm text-slate-600">We could not load this page. Your saved work is safe. Please try again.</p>
      <button type="button" onClick={reset} className="btn-primary mt-6">Try again</button>
    </div>
  );
}