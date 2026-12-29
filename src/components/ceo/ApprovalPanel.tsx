'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { postJson } from '@/lib/form-utils';

type Decision = 'approve' | 'reject' | 'changes';

interface Props {
  /** For example PE-2026-00124. */
  propertyId: string;
  /** A customer sale request (no worker account is involved). */
  isCustomer?: boolean;
}

interface Reply {
  ok: boolean;
  propertyId: string;
  status: string;
}

const NOTE_MIN = 5;
const NOTE_MAX = 500;

const DONE_TEXT: Record<Decision, string> = {
  approve: 'was approved and is now live on the website.',
  reject: 'was rejected.',
  changes: 'was sent back for correction.',
};
// These are the codes the approvals page already understands in its address.
const DONE_KEY: Record<Decision, string> = { approve: 'approved', reject: 'rejected', changes: 'changes' };

export default function ApprovalPanel({ propertyId, isCustomer = false }: Props) {
  const router = useRouter();
  const noteRef = useRef<HTMLTextAreaElement>(null);

  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<Decision | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function decide(decision: Decision) {
    if (busy) return;
    setError('');
    setNoteError('');

    const trimmed = note.trim();
    if (decision !== 'approve') {
      if (trimmed.length < NOTE_MIN) {
        setConfirming(false);
        setNoteError(
          isCustomer
            ? `Please write a note of at least ${NOTE_MIN} characters for the record.`
            : `Please write a note of at least ${NOTE_MIN} characters. The worker will read it.`,
        );
        noteRef.current?.focus();
        return;
      }
      if (trimmed.length > NOTE_MAX) {
        setNoteError(`The note is too long. Please keep it under ${NOTE_MAX} characters.`);
        noteRef.current?.focus();
        return;
      }
    }

    setBusy(decision);
    const result = await postJson<Reply>(`/api/ceo/properties/${encodeURIComponent(propertyId)}/review`, {
      decision,
      note: decision === 'approve' ? '' : trimmed,
    });

    if (result.ok) {
      // Stay "busy" while the next page opens, so a second click cannot repeat the decision.
      if (isCustomer) {
        toast.success(`${propertyId} ${DONE_TEXT[decision]}`);
        router.push('/ceo/sale-requests');
      } else {
        router.push(`/ceo/approvals?ok=${DONE_KEY[decision]}&id=${encodeURIComponent(propertyId)}`);
      }
      return;
    }

    setBusy(null);
    setConfirming(false);
    if (result.fieldErrors?.note) {
      setNoteError(result.fieldErrors.note);
      noteRef.current?.focus();
    }
    setError(result.error ?? 'Something went wrong. Please try again.');
    // 404 or 409: someone else already decided (or it was removed). Show the latest state of the page.
    if (result.status === 404 || result.status === 409) router.refresh();
  }

  const approving = busy === 'approve';

  return (
    <div className="space-y-3" aria-busy={busy !== null}>
      <div>
        <label className="label" htmlFor="ap-note">
          {isCustomer ? 'Note (needed to reject or request changes)' : 'Note to the worker (needed to reject or request changes)'}
        </label>
        <textarea
          id="ap-note"
          ref={noteRef}
          className="input resize-y"
          rows={4}
          maxLength={NOTE_MAX}
          disabled={busy !== null}
          aria-invalid={noteError ? true : undefined}
          value={note}
          placeholder="For example: the photos are blurry, please upload clearer ones."
          onChange={(e) => {
            setNote(e.target.value);
            setNoteError('');
          }}
        />
        <div className="mt-1 flex justify-between gap-3 text-xs">
          <span className={noteError ? 'font-medium text-coral-600' : 'text-transparent'} role={noteError ? 'alert' : undefined}>
            {noteError || '.'}
          </span>
          <span className="text-slate-400">{note.length}/{NOTE_MAX}</span>
        </div>
      </div>

      {confirming ? (
        <div role="group" aria-label="Confirm approval" className="rounded-xl border border-emerald-300 bg-emerald-50 p-4">
          <p className="text-sm font-semibold text-emerald-900">Publish this property on the website now?</p>
          <p className="mt-1 text-xs text-emerald-800/80">Its photos are copied to public storage and it appears for every visitor straight away.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => decide('approve')} disabled={busy !== null} className="btn bg-emerald-600 px-4 py-2 text-xs text-white hover:bg-emerald-700">
              {approving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
              Yes, approve and publish
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={busy !== null} className="btn-outline btn-sm">
              Cancel
            </button>
          </div>
          {approving ? (
            <p className="mt-3 text-xs font-medium text-emerald-900" role="status">
              Publishing the photos. This can take up to a minute. Please do not close this page.
            </p>
          ) : null}
        </div>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} disabled={busy !== null} className="btn w-full bg-emerald-600 text-white hover:bg-emerald-700">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Approve and publish
        </button>
      )}

      <button type="button" onClick={() => decide('changes')} disabled={busy !== null} className="btn w-full bg-violet-600 text-white hover:bg-violet-700">
        {busy === 'changes' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <AlertTriangle className="h-4 w-4" aria-hidden="true" />}
        Request changes
      </button>

      <button type="button" onClick={() => decide('reject')} disabled={busy !== null} className="btn-danger w-full">
        {busy === 'reject' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <XCircle className="h-4 w-4" aria-hidden="true" />}
        Reject
      </button>

      {error ? (
        <p className="rounded-xl bg-coral-500/10 px-4 py-3 text-sm text-coral-700" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}