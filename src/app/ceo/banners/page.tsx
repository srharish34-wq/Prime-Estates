import type { Metadata } from 'next';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, Eye, EyeOff, ImagePlus, Trash2 } from 'lucide-react';
import { audit } from '@/lib/audit';
import { connectDB } from '@/lib/db';
import { MAX_PUBLIC_IMAGE_MB, removePublicImage, uploadPublicImage } from '@/lib/images';
import { requireCeo } from '@/lib/rbac';
import Banner from '@/models/Banner';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Homepage Banners' };

const MAX_SLIDES = 25;
const OBJECT_ID = /^[a-f\d]{24}$/i;
const IMAGE_ERRORS = ['IMAGE_EMPTY', 'IMAGE_TYPE', 'IMAGE_SIZE', 'IMAGE_UPLOAD'];

type Search = { [key: string]: string | string[] | undefined };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const text = (v: FormDataEntryValue | null, max: number) => String(v ?? '').trim().slice(0, max);
const imageCode = (err: unknown) => (err instanceof Error && IMAGE_ERRORS.includes(err.message) ? err.message : 'IMAGE_UPLOAD');

function go(params: Record<string, string>): never {
  const u = new URL('/ceo/banners', 'http://local');
  Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
  redirect(u.pathname + u.search);
}

/** '' = no link, null = not allowed. Only a path on this site or a full https address is accepted. */
function cleanLink(raw: string): string | null {
  const v = raw.trim();
  if (!v) return '';
  if (v.startsWith('/') && !v.startsWith('//') && !/[\s\\]/.test(v)) return v.slice(0, 300);
  try {
    const u = new URL(v);
    if (u.protocol === 'https:' && u.hostname.includes('.') && !u.username && !u.password) return u.toString().slice(0, 500);
  } catch {
    /* not a valid address */
  }
  return null;
}

function readFields(f: FormData) {
  const headline = text(f.get('headline'), 80);
  const subheadline = text(f.get('subheadline'), 160);
  let buttonText = text(f.get('buttonText'), 30);
  const link = cleanLink(String(f.get('link') ?? ''));
  if (link && !buttonText) buttonText = 'Learn more';
  return { headline, subheadline, buttonText, link };
}

const fileOf = (f: FormData): File | null => {
  const v = f.get('image');
  return v instanceof File && v.size > 0 ? v : null;
};

async function resequence(ids: string[]) {
  if (ids.length === 0) return;
  await Banner.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { $set: { order: i } } } })));
}

const refresh = () => {
  revalidatePath('/');
  revalidatePath('/ceo/banners');
};

/* ---------- server actions ---------- */
async function addBanner(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const { headline, subheadline, buttonText, link } = readFields(formData);
  if (link === null) go({ e: 'LINK' });
  const file = fileOf(formData);
  if (!file) go({ e: 'IMAGE_EMPTY' });

  await connectDB();
  if ((await Banner.countDocuments()) >= MAX_SLIDES) go({ e: 'LIMIT' });

  let uploaded: { url: string; path: string } | null = null;
  let code = '';
  try {
    uploaded = await uploadPublicImage(file, 'banners');
  } catch (err) {
    code = imageCode(err);
  }
  if (!uploaded) go({ e: code || 'IMAGE_UPLOAD' });

  const last = await Banner.findOne().sort({ order: -1 }).select('order').lean<{ order?: number } | null>();
  const created = await Banner.create({
    imageUrl: uploaded.url, imagePath: uploaded.path, headline, subheadline, buttonText, link,
    isActive: formData.get('isActive') === 'on', order: (last?.order ?? -1) + 1,
  });

  // Two people adding at the same moment could pass the check above. Undo if the limit was crossed.
  if ((await Banner.countDocuments()) > MAX_SLIDES) {
    await Banner.deleteOne({ _id: created._id });
    await removePublicImage(uploaded.path);
    go({ e: 'LIMIT' });
  }

  await audit({ actorId: ceo.id, action: 'BANNER_ADDED', entityType: 'Banner', entityId: String(created._id) });
  refresh();
  go({ ok: 'ADDED' });
}

async function updateBanner(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const id = text(formData.get('id'), 40);
  if (!OBJECT_ID.test(id)) go({ e: 'INVALID' });
  const { headline, subheadline, buttonText, link } = readFields(formData);
  if (link === null) go({ e: 'LINK' });

  await connectDB();
  const set: Record<string, unknown> = { headline, subheadline, buttonText, link, isActive: formData.get('isActive') === 'on' };

  const file = fileOf(formData);
  let newPath = '';
  if (file) {
    try {
      const up = await uploadPublicImage(file, 'banners');
      set.imageUrl = up.url;
      set.imagePath = up.path;
      newPath = up.path;
    } catch (err) {
      go({ e: imageCode(err) });
    }
  }

  const before = await Banner.findOneAndUpdate({ _id: id }, { $set: set }).select('imagePath').lean<{ imagePath?: string } | null>();
  if (!before) {
    await removePublicImage(newPath);
    go({ e: 'NOT_FOUND' });
  }
  if (newPath) await removePublicImage(before.imagePath);

  await audit({ actorId: ceo.id, action: 'BANNER_UPDATED', entityType: 'Banner', entityId: id });
  refresh();
  go({ ok: 'UPDATED' });
}

async function toggleBanner(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const id = text(formData.get('id'), 40);
  const show = formData.get('to') === 'show';
  if (!OBJECT_ID.test(id)) go({ e: 'INVALID' });

  await connectDB();
  const done = await Banner.findOneAndUpdate({ _id: id }, { $set: { isActive: show } }).select('_id').lean();
  if (!done) go({ e: 'NOT_FOUND' });

  await audit({ actorId: ceo.id, action: show ? 'BANNER_SHOWN' : 'BANNER_HIDDEN', entityType: 'Banner', entityId: id });
  refresh();
  go({ ok: show ? 'SHOWN' : 'HIDDEN' });
}

async function moveBanner(formData: FormData) {
  'use server';
  await requireCeo();
  const id = text(formData.get('id'), 40);
  const dir = formData.get('dir') === 'up' ? -1 : 1;
  if (!OBJECT_ID.test(id)) go({ e: 'INVALID' });

  await connectDB();
  const all = await Banner.find().sort({ order: 1, createdAt: 1 }).select('_id').lean<{ _id: { toString(): string } }[]>();
  const ids = all.map((b) => b._id.toString());
  const i = ids.indexOf(id);
  const j = i + dir;
  if (i < 0) go({ e: 'NOT_FOUND' });
  if (j >= 0 && j < ids.length) {
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await resequence(ids);
  }
  refresh();
  go({ ok: 'MOVED' });
}

async function deleteBanner(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const id = text(formData.get('id'), 40);
  if (!OBJECT_ID.test(id)) go({ e: 'INVALID' });

  await connectDB();
  const gone = await Banner.findOneAndDelete({ _id: id }).select('imagePath').lean<{ imagePath?: string } | null>();
  if (!gone) go({ e: 'NOT_FOUND' });

  await removePublicImage(gone.imagePath);
  await audit({ actorId: ceo.id, action: 'BANNER_DELETED', entityType: 'Banner', entityId: id });
  refresh();
  go({ ok: 'DELETED' });
}

/* ---------- page ---------- */
const OK: Record<string, string> = {
  ADDED: 'Slide added.', UPDATED: 'Slide updated.', SHOWN: 'Slide is now visible on the home page.',
  HIDDEN: 'Slide hidden from the home page.', MOVED: 'Order changed.', DELETED: 'Slide deleted.',
};
const ERR: Record<string, string> = {
  INVALID: 'That request was not valid.',
  NOT_FOUND: 'That slide could not be found.',
  LINK: 'The link must start with / (a page on this site) or be a full https:// address.',
  LIMIT: `You can have at most ${MAX_SLIDES} slides. Delete one to add another.`,
  IMAGE_EMPTY: 'Please choose an image.',
  IMAGE_TYPE: 'Only JPG, PNG or WebP images are allowed.',
  IMAGE_SIZE: `The image is larger than ${MAX_PUBLIC_IMAGE_MB} MB. Please choose a smaller one.`,
  IMAGE_UPLOAD: 'The image could not be uploaded. Please try again.',
};

interface Slide {
  _id: { toString(): string };
  imageUrl?: string;
  headline?: string;
  subheadline?: string;
  buttonText?: string;
  link?: string;
  isActive?: boolean;
}

function Fields({ s }: { s?: Slide }) {
  const k = s?._id.toString() ?? 'new';
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className="label" htmlFor={`h-${k}`}>Headline</label>
        <input id={`h-${k}`} name="headline" defaultValue={s?.headline ?? ''} maxLength={80} placeholder="Find a place to call your own" className="input" />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor={`s-${k}`}>Small text under the headline (optional)</label>
        <input id={`s-${k}`} name="subheadline" defaultValue={s?.subheadline ?? ''} maxLength={160} className="input" />
      </div>
      <div>
        <label className="label" htmlFor={`b-${k}`}>Button text (optional)</label>
        <input id={`b-${k}`} name="buttonText" defaultValue={s?.buttonText ?? ''} maxLength={30} placeholder="Browse properties" className="input" />
      </div>
      <div>
        <label className="label" htmlFor={`l-${k}`}>Button opens (optional)</label>
        <input id={`l-${k}`} name="link" defaultValue={s?.link ?? ''} maxLength={500} placeholder="/buy or https://example.com" className="input" />
      </div>
      <div>
        <label className="label" htmlFor={`i-${k}`}>{s ? 'Replace image (optional)' : 'Image'}</label>
        <input id={`i-${k}`} name="image" type="file" accept="image/jpeg,image/png,image/webp" required={!s} className="input file:mr-3 file:rounded-full file:border-0 file:bg-navy-900 file:px-4 file:py-1.5 file:text-xs file:font-semibold file:text-white" />
        <p className="mt-1 text-xs text-slate-500">JPG, PNG or WebP, up to {MAX_PUBLIC_IMAGE_MB} MB. Best size: 1920 x 800 pixels.</p>
      </div>
      <label className="flex items-center gap-2 self-center text-sm text-slate-600">
        <input type="checkbox" name="isActive" defaultChecked={s ? s.isActive !== false : true} className="h-4 w-4 rounded border-navy-200 accent-navy-900" /> Show on the home page
      </label>
    </div>
  );
}

export default async function BannersPage({ searchParams }: { searchParams: Search }) {
  await requireCeo();
  await connectDB();

  const slides = await Banner.find().sort({ order: 1, createdAt: 1 }).lean<Slide[]>();
  const activeCount = slides.filter((s) => s.isActive !== false).length;
  const full = slides.length >= MAX_SLIDES;

  const okMsg = OK[one(searchParams.ok)];
  const errMsg = ERR[one(searchParams.e)];

  return (
    <>
      <div className="mb-8">
        <h1 className="font-display text-3xl">Homepage banners</h1>
        <p className="mt-1 text-sm text-slate-600">
          Up to {MAX_SLIDES} slides in the big slider on the home page. <strong className="text-navy-900">{slides.length}</strong> of {MAX_SLIDES} used, <strong className="text-navy-900">{activeCount}</strong> visible.
        </p>
      </div>

      {okMsg && <p className="mb-6 flex items-center gap-3 rounded-2xl border border-teal-500/30 bg-teal-500/5 px-5 py-3 text-sm text-teal-700" role="status"><CheckCircle2 className="h-5 w-5 shrink-0" /> {okMsg}</p>}
      {errMsg && <p className="mb-6 flex items-center gap-3 rounded-2xl border border-coral-500/40 bg-coral-500/10 px-5 py-3 text-sm text-coral-700" role="alert"><AlertTriangle className="h-5 w-5 shrink-0" /> {errMsg}</p>}

      <details className="card mb-8 p-5" open={slides.length === 0}>
        <summary className={`flex cursor-pointer list-none items-center gap-2 font-display text-lg ${full ? 'pointer-events-none opacity-50' : ''}`}>
          <ImagePlus className="h-5 w-5 text-gold-600" /> {full ? `All ${MAX_SLIDES} slides are used` : 'Add a new slide'}
        </summary>
        {!full && (
          <form action={addBanner} className="mt-5 space-y-5">
            <Fields />
            <button type="submit" className="btn-gold">Add slide</button>
          </form>
        )}
      </details>

      {slides.length === 0 ? (
        <div className="card px-6 py-14 text-center">
          <ImagePlus className="mx-auto h-10 w-10 text-navy-300" />
          <h2 className="mt-4 font-display text-xl">No slides yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">The home page shows a default banner until you add your own slides.</p>
        </div>
      ) : (
        <ol className="space-y-4">
          {slides.map((s, i) => {
            const id = s._id.toString();
            const active = s.isActive !== false;
            return (
              <li key={id} className="card p-4">
                <div className="flex flex-col gap-4 sm:flex-row">
                  <div className="relative aspect-[1920/800] w-full shrink-0 overflow-hidden rounded-xl bg-mist sm:w-72">
                    {s.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={s.imageUrl} alt={s.headline || `Slide ${i + 1}`} className={`h-full w-full object-cover ${active ? '' : 'opacity-40'}`} />
                    ) : null}
                    <span className="absolute left-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-navy-950/80 text-xs font-bold text-white">{i + 1}</span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`badge ${active ? 'bg-emerald-500 text-white' : 'bg-slate-500 text-white'}`}>{active ? 'Visible' : 'Hidden'}</span>
                    </div>
                    <p className="mt-2 truncate font-semibold text-navy-900">{s.headline || <span className="text-slate-400">No headline</span>}</p>
                    {s.subheadline ? <p className="truncate text-xs text-slate-500">{s.subheadline}</p> : null}
                    <p className="mt-1 truncate text-xs text-slate-500">{s.link ? `Button: "${s.buttonText}" opens ${s.link}` : 'No button'}</p>

                    <div className="mt-4 flex flex-wrap gap-2">
                      <form action={moveBanner}><input type="hidden" name="id" value={id} /><input type="hidden" name="dir" value="up" />
                        <button type="submit" disabled={i === 0} className="btn-outline btn-sm" aria-label={`Move slide ${i + 1} up`}><ArrowUp className="h-4 w-4" /></button></form>
                      <form action={moveBanner}><input type="hidden" name="id" value={id} /><input type="hidden" name="dir" value="down" />
                        <button type="submit" disabled={i === slides.length - 1} className="btn-outline btn-sm" aria-label={`Move slide ${i + 1} down`}><ArrowDown className="h-4 w-4" /></button></form>
                      <form action={toggleBanner}><input type="hidden" name="id" value={id} /><input type="hidden" name="to" value={active ? 'hide' : 'show'} />
                        <button type="submit" className="btn-outline btn-sm">{active ? <><EyeOff className="h-4 w-4" /> Hide</> : <><Eye className="h-4 w-4" /> Show</>}</button></form>
                    </div>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 border-t border-navy-100 pt-4 sm:grid-cols-2">
                  <details className="rounded-xl border border-navy-100 p-3 sm:col-span-2">
                    <summary className="cursor-pointer text-sm font-semibold text-navy-800">Edit slide</summary>
                    <form action={updateBanner} className="mt-4 space-y-5">
                      <input type="hidden" name="id" value={id} />
                      <Fields s={s} />
                      <button type="submit" className="btn-primary btn-sm">Save slide</button>
                    </form>
                  </details>
                  <details className="rounded-xl border border-coral-500/30 p-3 sm:col-span-2">
                    <summary className="cursor-pointer text-sm font-semibold text-coral-700">Delete slide</summary>
                    <p className="mt-2 text-xs text-slate-600">This removes the slide and its image for good.</p>
                    <form action={deleteBanner} className="mt-3"><input type="hidden" name="id" value={id} />
                      <button type="submit" className="btn-danger btn-sm"><Trash2 className="h-4 w-4" /> Yes, delete</button></form>
                  </details>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}