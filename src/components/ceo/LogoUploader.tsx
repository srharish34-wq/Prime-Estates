'use client';

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { MAX_UPLOAD_MB } from '@/lib/constants';

interface Props {
  /** The logo in use now: an uploaded web address, or the default file such as /logo/logo.png. */
  logoUrl: string;
  /** True when the CEO has uploaded one (so there is something to remove). */
  hasCustomLogo: boolean;
}

interface SettingsReply {
  settings?: { logoUrl?: string; hasCustomLogo?: boolean };
  error?: string;
  fieldErrors?: Record<string, string>;
}

const ACCEPT = ['image/jpeg', 'image/png', 'image/webp'];

/** A logo picture that falls back to the company name if the file cannot be shown. */
function LogoBox({ src, label }: { src: string; label: string }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => setFailed(false), [src]);

  return (
    <div className="flex h-36 items-center justify-center rounded-2xl border border-navy-100 bg-white p-4">
      {failed || !src ? (
        <span className="font-display text-2xl font-semibold text-navy-900">
          PRIME <span className="text-gold-500">ESTATES</span>
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={label} onError={() => setFailed(true)} className="max-h-full max-w-full object-contain" />
      )}
    </div>
  );
}

async function patch(body: FormData | string): Promise<{ ok: boolean; reply: SettingsReply; message: string }> {
  try {
    const res = await fetch('/api/ceo/settings', {
      method: 'PATCH',
      cache: 'no-store',
      ...(typeof body === 'string' ? { headers: { 'Content-Type': 'application/json' } } : {}),
      body,
    });
    let reply: SettingsReply = {};
    try {
      reply = (await res.json()) as SettingsReply;
    } catch {
      /* no body */
    }
    if (res.ok) return { ok: true, reply, message: '' };
    const message =
      reply.fieldErrors?.logo ||
      (typeof reply.error === 'string' ? reply.error : res.status === 429 ? 'Too many changes. Please wait a moment.' : 'Something went wrong. Please try again.');
    return { ok: false, reply, message };
  } catch {
    return { ok: false, reply: {}, message: 'Network problem. Please check your internet connection and try again.' };
  }
}

export default function LogoUploader({ logoUrl, hasCustomLogo }: Props) {
  const router = useRouter();
  const [current, setCurrent] = useState({ url: logoUrl, custom: hasCustomLogo });
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'upload' | 'remove' | 'prepare' | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const previewRef = useRef('');
  const inputRef = useRef<HTMLInputElement>(null);

  // Follow the page if it reloads with a different logo.
  useEffect(() => setCurrent({ url: logoUrl, custom: hasCustomLogo }), [logoUrl, hasCustomLogo]);

  useEffect(
    () => () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    },
    [],
  );

  function discardChoice() {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = '';
    setFile(null);
    setPreview('');
  }

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;

    setError('');
    if (!ACCEPT.includes(picked.type)) {
      setError('Only JPG, PNG or WebP images are allowed.');
      return;
    }

    const limit = MAX_UPLOAD_MB * 1024 * 1024;
    let ready = picked;
    // A crisp logo is left exactly as it is. Only a too-large file is reduced.
    if (picked.size > limit) {
      setBusy('prepare');
      try {
        const { default: compress } = await import('browser-image-compression');
        ready = await compress(picked, { maxSizeMB: 3, maxWidthOrHeight: 2000, useWebWorker: true });
      } catch {
        ready = picked;
      }
      setBusy(null);
      if (ready.size > limit) {
        setError(`The image is larger than ${MAX_UPLOAD_MB} MB. Please choose a smaller one.`);
        return;
      }
    }

    discardChoice();
    const url = URL.createObjectURL(ready);
    previewRef.current = url;
    setFile(ready);
    setPreview(url);
  }

  async function onUpload(e: FormEvent) {
    e.preventDefault();
    if (!file || busy) return;
    setBusy('upload');
    setError('');

    const fd = new FormData();
    fd.append('logo', file);
    const result = await patch(fd);
    setBusy(null);

    if (!result.ok) {
      setError(result.message);
      return;
    }
    const s = result.reply.settings;
    setCurrent({ url: s?.logoUrl || current.url, custom: s?.hasCustomLogo ?? true });
    discardChoice();
    toast.success('Logo updated. It now shows on the website.');
    router.refresh();
  }

  async function onRemove() {
    if (busy) return;
    setBusy('remove');
    setError('');
    const result = await patch(JSON.stringify({ removeLogo: true }));
    setBusy(null);
    setConfirmRemove(false);

    if (!result.ok) {
      setError(result.message);
      return;
    }
    const s = result.reply.settings;
    setCurrent({ url: s?.logoUrl ?? '', custom: false });
    toast.success('Your logo was removed. The default logo is used again.');
    router.refresh();
  }

  return (
    <div className="grid gap-6 sm:grid-cols-[260px_1fr]" aria-busy={busy !== null}>
      <div className="space-y-3">
        <div>
          <p className="label">Logo in use{current.custom ? '' : ' (default)'}</p>
          <LogoBox src={current.url} label="Current logo" />
        </div>
        {preview ? (
          <div>
            <p className="label">New logo (not saved yet)</p>
            <LogoBox src={preview} label="New logo preview" />
          </div>
        ) : null}
      </div>

      <div>
        <form onSubmit={onUpload} className="space-y-3">
          <label className="label" htmlFor="logo-file">Upload a new logo</label>
          <input
            id="logo-file"
            ref={inputRef}
            type="file"
            accept={ACCEPT.join(',')}
            onChange={onPick}
            disabled={busy !== null}
            className="input file:mr-3 file:rounded-full file:border-0 file:bg-navy-900 file:px-4 file:py-1.5 file:text-xs file:font-semibold file:text-white"
          />
          <p className="text-xs text-slate-500">
            PNG with a transparent background looks best. Up to {MAX_UPLOAD_MB} MB. Wide logos (about 4 times wider than tall) fit the header best.
          </p>
          {busy === 'prepare' ? <p className="text-xs font-medium text-navy-700" role="status">Preparing the image...</p> : null}

          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={!file || busy !== null} className="btn-primary btn-sm">
              {busy === 'upload' ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Uploading...</> : <><ImagePlus className="h-4 w-4" aria-hidden="true" /> Save this logo</>}
            </button>
            {file ? (
              <button type="button" onClick={discardChoice} disabled={busy !== null} className="btn-outline btn-sm">
                Choose a different file
              </button>
            ) : null}
          </div>
        </form>

        {error ? <p className="mt-4 rounded-xl bg-coral-500/10 px-4 py-3 text-sm text-coral-700" role="alert">{error}</p> : null}

        {current.custom ? (
          <div className="mt-6 border-t border-navy-100 pt-4">
            {confirmRemove ? (
              <div role="group" aria-label="Confirm removing the logo" className="rounded-xl border border-coral-500/30 bg-coral-500/5 p-4">
                <p className="text-sm font-semibold text-coral-700">Remove your logo and use the default one?</p>
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={onRemove} disabled={busy !== null} className="btn-danger btn-sm">
                    {busy === 'remove' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Trash2 className="h-4 w-4" aria-hidden="true" />} Yes, remove
                  </button>
                  <button type="button" onClick={() => setConfirmRemove(false)} disabled={busy !== null} className="btn-outline btn-sm">Cancel</button>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmRemove(true)} disabled={busy !== null} className="text-xs font-semibold text-coral-600 underline-offset-4 hover:underline">
                Remove my logo and use the default
              </button>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}