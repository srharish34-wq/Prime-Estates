'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

export default function DeleteDraftButton({ propertyId, redirectTo }: { propertyId: string; redirectTo?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function onDelete() {
    if (busy) return;
    if (!window.confirm('Delete this draft? This cannot be undone.')) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/worker/properties/${encodeURIComponent(propertyId)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error();
      toast.success('Draft deleted');
      if (redirectTo) router.push(redirectTo);
      router.refresh();
    } catch {
      toast.error('Could not delete the draft. Please try again.');
      setBusy(false);
    }
  }

  return (
    <button type="button" onClick={onDelete} disabled={busy} className="btn-outline btn-sm !border-coral-500/40 !text-coral-600 hover:!bg-coral-500 hover:!text-white">
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Delete
    </button>
  );
}