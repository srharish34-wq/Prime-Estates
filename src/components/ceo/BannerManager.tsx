'use client';

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import {
  DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { AlertTriangle, ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, ImagePlus, Loader2, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/components/ui/button';
import { MAX_UPLOAD_MB } from '@/lib/constants';

export interface BannerItem {
  id: string;
  imageUrl: string;
  headline: string;
  subheadline: string;
  buttonText: string;
  link: string;
  isActive: boolean;
  order: number;
}

interface Props {
  /** Optional: slides the page already has. Without it, the component loads them itself. */
  initial?: BannerItem[];
  max?: number;
}

const MAX_SLIDES = 25;
const ACCEPT = ['image/jpeg', 'image/png', 'image/webp'];
const LINK_MESSAGE = 'The link must start with / (a page on this site) or be a full https:// address.';

/* ---------- small helpers ---------- */
interface ApiResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  fieldErrors?: Record<string, string>;
}

/** A fetch that always gives a clean result and never throws. */
async function request<T>(url: string, init: RequestInit = {}): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, { cache: 'no-store', ...init });
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      /* no body */
    }
    const body = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
    if (res.ok) return { ok: true, status: res.status, data: body as T };
    return {
      ok: false,
      status: res.status,
      error:
        typeof body.error === 'string'
          ? body.error
          : res.status === 429
            ? 'Too many changes. Please wait a moment.'
            : 'Something went wrong. Please try again.',
      fieldErrors: body.fieldErrors && typeof body.fieldErrors === 'object' ? (body.fieldErrors as Record<string, string>) : undefined,
    };
  } catch {
    return { ok: false, status: 0, error: 'Network problem. Please check your internet connection and try again.' };
  }
}

const asJson = (method: 'PATCH', body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** Null when the link is fine, otherwise the message to show. */
function checkLink(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (v.startsWith('/')) return !v.startsWith('//') && !/[\s\\]/.test(v) ? null : LINK_MESSAGE;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && u.hostname.includes('.') && !u.username && !u.password ? null : LINK_MESSAGE;
  } catch {
    return LINK_MESSAGE;
  }
}

/** Checks the type, shrinks big photos in the browser, and checks the final size. */
async function prepareImage(file: File): Promise<File> {
  if (!ACCEPT.includes(file.type)) throw new Error('Only JPG, PNG or WebP images are allowed.');
  const limit = MAX_UPLOAD_MB * 1024 * 1024;
  let out = file;
  if (file.size > 1.5 * 1024 * 1024) {
    try {
      const { default: compress } = await import('browser-image-compression');
      out = await compress(file, { maxSizeMB: 1.5, maxWidthOrHeight: 2400, useWebWorker: true, initialQuality: 0.85 });
    } catch {
      out = file; // fall back to the original if shrinking fails
    }
  }
  if (out.size > limit) throw new Error(`The image is larger than ${MAX_UPLOAD_MB} MB. Please choose a smaller one.`);
  return out;
}

/* ---------- the add / edit form ---------- */
interface FormProps {
  slide?: BannerItem;
  onSaved: () => void;
  onCancel: () => void;
}

function SlideForm({ slide, onSaved, onCancel }: FormProps) {
  const prefix = `sf-${slide?.id ?? 'new'}`;

  const [headline, setHeadline] = useState(slide?.headline ?? '');
  const [subheadline, setSubheadline] = useState(slide?.subheadline ?? '');
  const [buttonText, setButtonText] = useState(slide?.buttonText ?? '');
  const [link, setLink] = useState(slide?.link ?? '');
  const [isActive, setIsActive] = useState(slide ? slide.isActive : true);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState('');
  const previewRef = useRef('');

  useEffect(
    () => () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    },
    [],
  );

  const clear = (key: string) => setErrors((p) => (p[key] ? { ...p, [key]: '' } : p));

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    e.target.value = ''; // lets the same file be chosen again
    if (!picked) return;

    clear('image');
    setPreparing(true);
    try {
      const ready = await prepareImage(picked);
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      const url = URL.createObjectURL(ready);
      previewRef.current = url;
      setFile(ready);
      setPreview(url);
    } catch (err) {
      setErrors((p) => ({ ...p, image: err instanceof Error ? err.message : 'That image could not be used.' }));
    } finally {
      setPreparing(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy || preparing) return;
    setServerError('');

    const errs: Record<string, string> = {};
    if (!slide && !file) errs.image = 'Please choose an image.';
    const linkError = checkLink(link);
    if (linkError) errs.link = linkError;
    if (Object.keys(errs).length) {
      setErrors(errs);
      const first = Object.keys(errs)[0];
      document.getElementById(`${prefix}-${first}`)?.focus();
      return;
    }

    const fd = new FormData();
    if (slide) {
      fd.append('action', 'update');
      fd.append('id', slide.id);
    }
    fd.append('headline', headline.trim());
    fd.append('subheadline', subheadline.trim());
    fd.append('buttonText', buttonText.trim());
    fd.append('link', link.trim());
    fd.append('isActive', isActive ? 'true' : 'false'); // always sent, so an unticked box really hides the slide
    if (file) fd.append('image', file);

    setBusy(true);
    const result = await request('/api/ceo/banners', { method: slide ? 'PATCH' : 'POST', body: fd });
    setBusy(false);

    if (!result.ok) {
      if (result.fieldErrors) setErrors(result.fieldErrors);
      setServerError(result.error ?? 'Something went wrong. Please try again.');
      return;
    }
    toast.success(slide ? 'Slide updated.' : 'Slide added.');
    onSaved();
  }

  const shown = preview || slide?.imageUrl || '';

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label" htmlFor={`${prefix}-headline`}>Headline</label>
          <input id={`${prefix}-headline`} className="input" maxLength={80} placeholder="Find a place to call your own" value={headline} onChange={(e) => setHeadline(e.target.value)} />
          {errors.headline ? <p className="field-error" role="alert">{errors.headline}</p> : null}
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor={`${prefix}-subheadline`}>Small text under the headline (optional)</label>
          <input id={`${prefix}-subheadline`} className="input" maxLength={160} value={subheadline} onChange={(e) => setSubheadline(e.target.value)} />
          {errors.subheadline ? <p className="field-error" role="alert">{errors.subheadline}</p> : null}
        </div>
        <div>
          <label className="label" htmlFor={`${prefix}-buttonText`}>Button text (optional)</label>
          <input id={`${prefix}-buttonText`} className="input" maxLength={30} placeholder="Browse properties" value={buttonText} onChange={(e) => setButtonText(e.target.value)} />
          {errors.buttonText ? <p className="field-error" role="alert">{errors.buttonText}</p> : null}
        </div>
        <div>
          <label className="label" htmlFor={`${prefix}-link`}>Button opens (optional)</label>
          <input
            id={`${prefix}-link`}
            className="input"
            maxLength={500}
            placeholder="/buy or https://example.com"
            value={link}
            aria-invalid={errors.link ? true : undefined}
            onChange={(e) => {
              setLink(e.target.value);
              clear('link');
            }}
          />
          {errors.link ? <p className="field-error" role="alert">{errors.link}</p> : null}
        </div>
      </div>

      <div>
        <label className="label" htmlFor={`${prefix}-image`}>{slide ? 'Replace image (optional)' : 'Image'}{!slide ? <span className="text-coral-500"> *</span> : null}</label>
        <input
          id={`${prefix}-image`}
          type="file"
          accept={ACCEPT.join(',')}
          onChange={onPick}
          disabled={preparing}
          className="input file:mr-3 file:rounded-full file:border-0 file:bg-navy-900 file:px-4 file:py-1.5 file:text-xs file:font-semibold file:text-white"
        />
        <p className="mt-1 text-xs text-slate-500">
          JPG, PNG or WebP, up to {MAX_UPLOAD_MB} MB. Best size: 1920 x 800 pixels. Large photos are reduced automatically.
        </p>
        {preparing ? <p className="mt-1 text-xs font-medium text-navy-700" role="status">Preparing the image...</p> : null}
        {errors.image ? <p className="field-error" role="alert">{errors.image}</p> : null}
        {shown ? (
          <div className="mt-3 aspect-[1920/800] w-full max-w-sm overflow-hidden rounded-xl bg-mist">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={shown} alt="Slide preview" className="h-full w-full object-cover" />
          </div>
        ) : null}
      </div>

      <label className="flex items-center gap-2 text-sm text-slate-600">
        <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="h-4 w-4 rounded border-navy-200 accent-navy-900" />
        Show on the home page
      </label>

      {serverError ? <p className="rounded-xl bg-coral-500/10 px-4 py-3 text-sm text-coral-700" role="alert">{serverError}</p> : null}

      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy || preparing} className="btn-gold btn-sm">
          {busy ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Saving...</> : slide ? 'Save slide' : 'Add slide'}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className="btn-outline btn-sm">Cancel</button>
      </div>
    </form>
  );
}

/* ---------- one draggable slide ---------- */
interface RowProps {
  item: BannerItem;
  index: number;
  total: number;
  locked: boolean;
  busy: boolean;
  onMove: (direction: -1 | 1) => void;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
  children?: ReactNode;
}

function SlideRow({ item, index, total, locked, busy, onMove, onToggle, onEdit, onDelete, children }: RowProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: locked,
  });
  const style = { transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 20 : undefined };

  return (
    <li ref={setNodeRef} style={style} className={cn('card p-4', isDragging && 'shadow-premium ring-2 ring-gold-400')}>
      <div className="flex gap-3">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          disabled={locked}
          aria-label={`Drag slide ${index + 1} to change its order`}
          className="mt-1 flex h-9 w-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-slate-400 transition hover:bg-navy-50 hover:text-navy-800 active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-40"
        >
          <GripVertical className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="flex min-w-0 flex-1 flex-col gap-4 sm:flex-row">
          <div className="relative aspect-[1920/800] w-full shrink-0 overflow-hidden rounded-xl bg-mist sm:w-64">
            {item.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={item.imageUrl} alt={item.headline || `Slide ${index + 1}`} className={cn('h-full w-full object-cover', !item.isActive && 'opacity-40')} />
            ) : null}
            <span className="absolute left-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-navy-950/80 text-xs font-bold text-white">{index + 1}</span>
          </div>

          <div className="min-w-0 flex-1">
            <span className={cn('badge', item.isActive ? 'bg-emerald-500 text-white' : 'bg-slate-500 text-white')}>{item.isActive ? 'Visible' : 'Hidden'}</span>
            <p className="mt-2 truncate font-semibold text-navy-900">{item.headline || <span className="text-slate-400">No headline</span>}</p>
            {item.subheadline ? <p className="truncate text-xs text-slate-500">{item.subheadline}</p> : null}
            <p className="mt-1 truncate text-xs text-slate-500">{item.link ? `Button "${item.buttonText}" opens ${item.link}` : 'No button'}</p>

            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={() => onMove(-1)} disabled={locked || index === 0} className="btn-outline btn-sm" aria-label={`Move slide ${index + 1} up`}>
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              </button>
              <button type="button" onClick={() => onMove(1)} disabled={locked || index === total - 1} className="btn-outline btn-sm" aria-label={`Move slide ${index + 1} down`}>
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
              </button>
              <button type="button" onClick={onToggle} disabled={locked || busy} className="btn-outline btn-sm">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : item.isActive ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                {item.isActive ? 'Hide' : 'Show'}
              </button>
              <button type="button" onClick={onEdit} disabled={locked} className="btn-outline btn-sm"><Pencil className="h-4 w-4" aria-hidden="true" /> Edit</button>
              <button type="button" onClick={onDelete} disabled={locked} className="btn-outline btn-sm !border-coral-500/40 !text-coral-600 hover:!bg-coral-500 hover:!text-white">
                <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
              </button>
            </div>
          </div>
        </div>
      </div>
      {children}
    </li>
  );
}

/* ---------- the manager ---------- */
export default function BannerManager({ initial, max: maxProp = MAX_SLIDES }: Props) {
  const [items, setItems] = useState<BannerItem[]>(initial ?? []);
  const [max, setMax] = useState(maxProp);
  const [loading, setLoading] = useState(!initial);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [reordering, setReordering] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const load = useCallback(async () => {
    const result = await request<{ items: BannerItem[]; max?: number }>('/api/ceo/banners');
    const list = result.data?.items;
    if (!result.ok || !Array.isArray(list)) {
      setLoadError(result.error ?? 'Could not load the slides.');
      setLoading(false);
      return;
    }
    setItems(list);
    if (typeof result.data?.max === 'number') setMax(result.data.max);
    setLoadError('');
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!initial) void load();
  }, [initial, load]);

  const active = items.filter((i) => i.isActive).length;
  const full = items.length >= max;
  const locked = reordering || deleting;

  async function saveOrder(next: BannerItem[]) {
    if (reordering) return;
    const before = items;
    setItems(next); // the list moves at once, and goes back if saving fails
    setReordering(true);
    setActionError('');
    const result = await request('/api/ceo/banners', asJson('PATCH', { action: 'reorder', ids: next.map((i) => i.id) }));
    setReordering(false);
    if (!result.ok) {
      setItems(before);
      setActionError(result.error ?? 'The order could not be saved.');
      if (result.status === 400) void load(); // another person changed the slides, so show the latest
    }
  }

  function onDragEnd(e: DragEndEvent) {
    const { active: a, over } = e;
    if (!over || a.id === over.id || reordering) return;
    const from = items.findIndex((i) => i.id === a.id);
    const to = items.findIndex((i) => i.id === over.id);
    if (from < 0 || to < 0) return;
    void saveOrder(arrayMove(items, from, to));
  }

  function move(index: number, direction: -1 | 1) {
    const to = index + direction;
    if (to < 0 || to >= items.length) return;
    void saveOrder(arrayMove(items, index, to));
  }

  async function toggle(item: BannerItem) {
    if (busyId) return;
    setBusyId(item.id);
    setActionError('');
    const result = await request('/api/ceo/banners', asJson('PATCH', { action: 'setActive', id: item.id, active: !item.isActive }));
    setBusyId(null);
    if (!result.ok) {
      setActionError(result.error ?? 'Could not change the slide.');
      if (result.status === 404) void load();
      return;
    }
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, isActive: !item.isActive } : i)));
    toast.success(item.isActive ? 'Slide hidden from the home page.' : 'Slide is now visible on the home page.');
  }

  async function remove(item: BannerItem) {
    if (deleting) return;
    setDeleting(true);
    setActionError('');
    const result = await request(`/api/ceo/banners?id=${encodeURIComponent(item.id)}`, { method: 'DELETE' });
    setDeleting(false);
    if (!result.ok && result.status !== 404) {
      setActionError(result.error ?? 'Could not delete the slide.');
      return;
    }
    setDeleteId(null);
    setItems((prev) => prev.filter((i) => i.id !== item.id));
    toast.success('Slide deleted.');
  }

  function saved() {
    setAdding(false);
    setEditId(null);
    void load();
  }

  return (
    <section aria-label="Homepage banner slides">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-slate-600">
          <strong className="text-navy-900">{items.length}</strong> of {max} slides used, <strong className="text-navy-900">{active}</strong> visible.
          Drag the handle (or use the arrows) to change the order.
        </p>
        <button
          type="button"
          onClick={() => {
            setAdding((a) => !a);
            setEditId(null);
          }}
          disabled={full && !adding}
          className="btn-gold btn-sm"
          aria-expanded={adding}
        >
          <ImagePlus className="h-4 w-4" aria-hidden="true" /> {adding ? 'Close' : full ? `All ${max} slides used` : 'Add a new slide'}
        </button>
      </div>

      {adding ? (
        <div className="card mt-5 p-5">
          <h2 className="mb-4 font-display text-lg">New slide</h2>
          <SlideForm onSaved={saved} onCancel={() => setAdding(false)} />
        </div>
      ) : null}

      {actionError ? (
        <p className="mt-5 flex items-start gap-2 rounded-xl bg-coral-500/10 px-4 py-3 text-sm text-coral-700" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {actionError}
        </p>
      ) : null}

      <div className="mt-6" aria-busy={loading || reordering}>
        {loading ? (
          <div className="space-y-4" aria-label="Loading slides">
            {[0, 1, 2].map((i) => <div key={i} className="skeleton h-36 rounded-2xl" />)}
          </div>
        ) : loadError ? (
          <div className="card px-6 py-12 text-center" role="alert">
            <p className="text-sm text-coral-700">{loadError}</p>
            <button type="button" onClick={() => { setLoading(true); void load(); }} className="btn-primary btn-sm mt-4">Try again</button>
          </div>
        ) : items.length === 0 ? (
          <div className="card px-6 py-14 text-center">
            <ImagePlus className="mx-auto h-10 w-10 text-navy-300" aria-hidden="true" />
            <h2 className="mt-4 font-display text-xl">No slides yet</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">The home page shows a default banner until you add your own slides.</p>
          </div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
              <ol className="space-y-4">
                {items.map((item, index) => (
                  <SlideRow
                    key={item.id}
                    item={item}
                    index={index}
                    total={items.length}
                    locked={locked}
                    busy={busyId === item.id}
                    onMove={(d) => move(index, d)}
                    onToggle={() => void toggle(item)}
                    onEdit={() => { setEditId((id) => (id === item.id ? null : item.id)); setDeleteId(null); setAdding(false); }}
                    onDelete={() => { setDeleteId((id) => (id === item.id ? null : item.id)); setEditId(null); }}
                  >
                    {editId === item.id ? (
                      <div className="mt-4 border-t border-navy-100 pt-4">
                        <SlideForm slide={item} onSaved={saved} onCancel={() => setEditId(null)} />
                      </div>
                    ) : null}
                    {deleteId === item.id ? (
                      <div className="mt-4 rounded-xl border border-coral-500/30 bg-coral-500/5 p-4" role="group" aria-label="Confirm delete">
                        <p className="text-sm font-semibold text-coral-700">Delete this slide and its image for good?</p>
                        <div className="mt-3 flex gap-2">
                          <button type="button" onClick={() => void remove(item)} disabled={deleting} className="btn-danger btn-sm">
                            {deleting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Trash2 className="h-4 w-4" aria-hidden="true" />} Yes, delete
                          </button>
                          <button type="button" onClick={() => setDeleteId(null)} disabled={deleting} className="btn-outline btn-sm">Cancel</button>
                        </div>
                      </div>
                    ) : null}
                  </SlideRow>
                ))}
              </ol>
            </SortableContext>
          </DndContext>
        )}
      </div>
    </section>
  );
}