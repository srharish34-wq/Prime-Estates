'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCheck, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { postJson } from '@/lib/form-utils';

export default function MarkAllReadButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function onClick() {
    if (busy) return;
    setBusy(true);
    const result = await postJson('/api/worker/notifications', { action: 'markAllRead' });
    setBusy(false);
    if (!result.ok) {
      toast.error(result.error ?? 'Could not update notifications.');
      return;
    }
    router.refresh();
  }

  return (
    <button type="button" onClick={onClick} disabled={busy} className="btn-outline btn-sm">
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCheck className="h-4 w-4" />} Mark all as read
    </button>
  );
}