'use client';

import { useRef, useState, type ChangeEvent, type DragEvent, type Dispatch, type SetStateAction } from 'react';
import { AlertCircle, ImagePlus, Star, Trash2, X } from 'lucide-react';
import { MAX_IMAGES, MAX_ORIGINAL_IMAGE_MB, MAX_UPLOAD_MB } from '@/lib/constants';

export interface UploadedImage {
  path: string;
  previewUrl: string;
}

interface Pending {
  id: string;
  name: string;
  previewUrl: string;
  progress: number;
  error?: string;
}

interface Props {
  /** Worker: /api/worker/upload-url.  Customer (Sell page): /api/sale-requests. */
  endpoint: string;
  draftKey: string;
  images: UploadedImage[];
  setImages: Dispatch<SetStateAction<UploadedImage[]>>;
  onChange?: () => void;
  error?: string;
  max?: number;
}

const ACCEPT = ['image/jpeg', 'image/png', 'image/webp'];
const mb = (n: number) => n * 1024 * 1024;

async function prepare(file: File): Promise<File> {
  if (!ACCEPT.includes(file.type)) throw new Error('Only JPG, PNG or WebP photos are allowed.');
  if (file.size > mb(MAX_ORIGINAL_IMAGE_MB)) throw new Error(`This photo is larger than ${MAX_ORIGINAL_IMAGE_MB} MB.`);
  let out = file;
  try {
    const { default: compress } = await import('browser-image-compression');
    out = await compress(file, { maxSizeMB: 1.2, maxWidthOrHeight: 1920, useWebWorker: true, initialQuality: 0.82 });
  } catch {
    out = file; // fall back to the original if compression fails
  }
  if (out.size > mb(MAX_UPLOAD_MB)) throw new Error(`This photo is still larger than ${MAX_UPLOAD_MB} MB. Please use a smaller one.`);
  return out;
}

function upload(endpoint: string, file: File, draftKey: string, onProgress: (p: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint);
    xhr.timeout = 120000;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let json: { path?: string; error?: string } | null = null;
      try {
        json = JSON.parse(xhr.responseText);
      } catch {
        /* not json */
      }
      if (xhr.status >= 200 && xhr.status < 300 && json?.path) resolve(json.path);
      else if (xhr.status === 429) reject(new Error('Too many uploads. Please wait a moment and try again.'));
      else reject(new Error(json?.error || 'Upload failed. Please try again.'));
    };
    xhr.onerror = () => reject(new Error('Network problem. Please try again.'));
    xhr.ontimeout = () => reject(new Error('The upload took too long. Please try again.'));
    const body = new FormData();
    body.append('file', file);
    body.append('draftKey', draftKey);
    xhr.send(body);
  });
}

export default function ImageUploader({ endpoint, draftKey, images, setImages, onChange, error, max = MAX_IMAGES }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [notice, setNotice] = useState('');
  const [dragging, setDragging] = useState(false);

  const busyCount = pending.filter((p) => !p.error).length;

  async function handleOne(file: File) {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const previewUrl = URL.createObjectURL(file);
    setPending((p) => [...p, { id, name: file.name, previewUrl, progress: 0 }]);
    try {
      const ready = await prepare(file);
      const path = await upload(endpoint, ready, draftKey, (progress) =>
        setPending((p) => p.map((x) => (x.id === id ? { ...x, progress } : x))),
      );
      setImages((prev) => (prev.some((i) => i.path === path) ? prev : [...prev, { path, previewUrl }]));
      setPending((p) => p.filter((x) => x.id !== id));
      onChange?.();
    } catch (err) {
      URL.revokeObjectURL(previewUrl);
      const message = err instanceof Error ? err.message : 'Upload failed.';
      setPending((p) => p.map((x) => (x.id === id ? { ...x, error: message } : x)));
    }
  }

  async function addFiles(list: FileList | File[]) {
    setNotice('');
    const files = Array.from(list);
    if (files.length === 0) return;

    const room = max - images.length - busyCount;
    if (room <= 0) {
      setNotice(`You can add up to ${max} photos.`);
      return;
    }
    const accepted = files.slice(0, room);
    if (files.length > room) setNotice(`Only ${room} more ${room === 1 ? 'photo' : 'photos'} could be added (maximum ${max}).`);

    // Upload three at a time so a big batch stays fast and does not freeze the phone.
    const queue = [...accepted];
    const worker = async () => {
      while (queue.length) {
        const f = queue.shift();
        if (f) await handleOne(f);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    if (e.target.files) void addFiles(e.target.files);
    e.target.value = ''; // allows picking the same file again
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) void addFiles(e.dataTransfer.files);
  }

  function remove(path: string) {
    setImages((prev) => {
      const gone = prev.find((i) => i.path === path);
      if (gone?.previewUrl.startsWith('blob:')) URL.revokeObjectURL(gone.previewUrl);
      return prev.filter((i) => i.path !== path);
    });
    onChange?.();
  }

  function makeCover(path: string) {
    setImages((prev) => {
      const pick = prev.find((i) => i.path === path);
      return pick ? [pick, ...prev.filter((i) => i.path !== path)] : prev;
    });
    onChange?.();
  }

  return (
    <div id="pf-images" tabIndex={-1} className="outline-none">
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`rounded-2xl border-2 border-dashed px-4 py-8 text-center transition ${
          dragging ? 'border-gold-500 bg-gold-50' : error ? 'border-coral-500 bg-coral-500/5' : 'border-navy-200 bg-mist'
        }`}
      >
        <ImagePlus className="mx-auto h-8 w-8 text-navy-400" />
        <p className="mt-2 text-sm font-semibold text-navy-900">Drag photos here, or</p>
        <button type="button" onClick={() => inputRef.current?.click()} className="btn-primary btn-sm mt-3" disabled={images.length + busyCount >= max}>
          Choose photos
        </button>
        <input ref={inputRef} type="file" accept={ACCEPT.join(',')} multiple className="sr-only" onChange={onPick} tabIndex={-1} />
        <p className="mt-3 text-xs text-slate-500">
          JPG, PNG or WebP. Up to {max} photos ({images.length} added). Large photos are reduced automatically.
        </p>
      </div>

      {error ? <p className="field-error" role="alert">{error}</p> : null}
      {notice ? <p className="mt-2 text-xs font-medium text-gold-700" role="status">{notice}</p> : null}

      {(images.length > 0 || pending.length > 0) && (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {images.map((img, i) => (
            <li key={img.path} className="relative aspect-square overflow-hidden rounded-xl border border-navy-100 bg-mist">
              {img.previewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={img.previewUrl} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">No preview</div>
              )}
              {i === 0 ? (
                <span className="badge absolute left-2 top-2 bg-gold-gradient text-navy-950"><Star className="mr-1 h-3 w-3" /> Cover</span>
              ) : null}
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-black/70 to-transparent p-2">
                {i !== 0 ? (
                  <button type="button" onClick={() => makeCover(img.path)} className="rounded-full bg-white/90 px-2 py-1 text-[10px] font-semibold text-navy-900">
                    Make cover
                  </button>
                ) : <span />}
                <button type="button" onClick={() => remove(img.path)} aria-label={`Remove photo ${i + 1}`} className="rounded-full bg-white/90 p-1.5 text-coral-600">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </li>
          ))}

          {pending.map((p) => (
            <li key={p.id} className="relative aspect-square overflow-hidden rounded-xl border border-navy-100 bg-mist">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.previewUrl} alt="" className={`h-full w-full object-cover ${p.error ? 'opacity-30' : 'opacity-60'}`} />
              {p.error ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-2 text-center">
                  <AlertCircle className="h-5 w-5 text-coral-600" />
                  <p className="text-[10px] font-medium leading-tight text-coral-600">{p.error}</p>
                  <button type="button" onClick={() => { URL.revokeObjectURL(p.previewUrl); setPending((x) => x.filter((y) => y.id !== p.id)); }} className="mt-1 inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-navy-900">
                    <X className="h-3 w-3" /> Dismiss
                  </button>
                </div>
              ) : (
                <div className="absolute inset-x-3 bottom-3">
                  <div className="h-1.5 overflow-hidden rounded-full bg-white/70">
                    <div className="h-full rounded-full bg-gold-500 transition-all" style={{ width: `${Math.max(6, p.progress)}%` }} />
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}