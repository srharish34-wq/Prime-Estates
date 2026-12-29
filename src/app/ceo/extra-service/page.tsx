import type { Metadata } from 'next';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { AlertTriangle, CheckCircle2, ExternalLink } from 'lucide-react';
import { audit } from '@/lib/audit';
import { connectDB } from '@/lib/db';
import { MAX_PUBLIC_IMAGE_MB, removePublicImage, uploadPublicImage } from '@/lib/images';
import { requireCeo } from '@/lib/rbac';
import { EXTRA_SERVICE_DEFAULT } from '@/lib/site-config';
import ExtraService from '@/models/ExtraService';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Extra Service' };

const IMAGE_ERRORS = ['IMAGE_EMPTY', 'IMAGE_TYPE', 'IMAGE_SIZE', 'IMAGE_UPLOAD'];

type Search = { [key: string]: string | string[] | undefined };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const text = (v: FormDataEntryValue | null, max: number) => String(v ?? '').trim().slice(0, max);
const imageCode = (err: unknown) => (err instanceof Error && IMAGE_ERRORS.includes(err.message) ? err.message : 'IMAGE_UPLOAD');

function go(params: Record<string, string>): never {
  const u = new URL('/ceo/extra-service', 'http://local');
  Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
  redirect(u.pathname + u.search);
}

/** Only a full https address of another website is allowed. */
function cleanUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' || !u.hostname.includes('.') || u.username || u.password) return null;
    return u.toString().slice(0, 500);
  } catch {
    return null;
  }
}

async function saveService(formData: FormData) {
  'use server';
  const ceo = await requireCeo();

  const title = text(formData.get('title'), 60);
  const content = text(formData.get('content'), 300);
  const buttonText = text(formData.get('buttonText'), 30);
  const url = cleanUrl(String(formData.get('url') ?? ''));
  const isActive = formData.get('isActive') === 'on';
  const removeImage = formData.get('removeImage') === 'on';

  if (title.length < 2) go({ e: 'TITLE' });
  if (content.length < 10) go({ e: 'CONTENT' });
  if (buttonText.length < 2) go({ e: 'BUTTON' });
  if (!url) go({ e: 'URL' });

  await connectDB();
  const old = await ExtraService.findOne().select('imagePath').lean<{ imagePath?: string } | null>();

  const set: Record<string, unknown> = { title, content, buttonText, url, isActive };
  let newPath = '';
  const file = formData.get('image');
  if (file instanceof File && file.size > 0) {
    try {
      const up = await uploadPublicImage(file, 'extra-service');
      set.imageUrl = up.url;
      set.imagePath = up.path;
      newPath = up.path;
    } catch (err) {
      go({ e: imageCode(err) });
    }
  } else if (removeImage) {
    set.imageUrl = '';
    set.imagePath = '';
  }

  await ExtraService.findOneAndUpdate({}, { $set: set }, { upsert: true, new: true, setDefaultsOnInsert: true });
  if ((newPath || removeImage) && old?.imagePath) await removePublicImage(old.imagePath);

  await audit({ actorId: ceo.id, action: 'EXTRA_SERVICE_UPDATED', entityType: 'ExtraService', entityId: 'extra-service', details: { url, isActive } });
  revalidatePath('/');
  revalidatePath('/ceo/extra-service');
  go({ ok: 'SAVED' });
}

const ERR: Record<string, string> = {
  TITLE: 'Please enter a title (at least 2 characters).',
  CONTENT: 'Please write a short description (at least 10 characters).',
  BUTTON: 'Please enter the button text.',
  URL: 'Enter the full website address starting with https:// (for example https://retrobeatscbe.com).',
  IMAGE_TYPE: 'Only JPG, PNG or WebP images are allowed.',
  IMAGE_SIZE: `The image is larger than ${MAX_PUBLIC_IMAGE_MB} MB. Please choose a smaller one.`,
  IMAGE_EMPTY: 'That image file is empty.',
  IMAGE_UPLOAD: 'The image could not be uploaded. Please try again.',
};

export default async function ExtraServicePage({ searchParams }: { searchParams: Search }) {
  await requireCeo();
  await connectDB();

  const doc = await ExtraService.findOne().lean<{ title?: string; content?: string; imageUrl?: string; buttonText?: string; url?: string; isActive?: boolean } | null>();
  const v = {
    title: doc?.title ?? EXTRA_SERVICE_DEFAULT.title,
    content: doc?.content ?? EXTRA_SERVICE_DEFAULT.content,
    buttonText: doc?.buttonText ?? EXTRA_SERVICE_DEFAULT.buttonText,
    url: doc?.url ?? EXTRA_SERVICE_DEFAULT.url,
    imageUrl: doc?.imageUrl ?? '',
    isActive: doc ? doc.isActive !== false : EXTRA_SERVICE_DEFAULT.isActive,
  };

  const saved = one(searchParams.ok) === 'SAVED';
  const errMsg = ERR[one(searchParams.e)];

  return (
    <>
      <div className="mb-8">
        <h1 className="font-display text-3xl">Extra service</h1>
        <p className="mt-1 text-sm text-slate-600">One banner on the home page for your other service. Visitors who click it go to the website below, which opens in a new tab.</p>
      </div>

      {saved && <p className="mb-6 flex items-center gap-3 rounded-2xl border border-teal-500/30 bg-teal-500/5 px-5 py-3 text-sm text-teal-700" role="status"><CheckCircle2 className="h-5 w-5 shrink-0" /> Saved. The home page is updated.</p>}
      {errMsg && <p className="mb-6 flex items-center gap-3 rounded-2xl border border-coral-500/40 bg-coral-500/10 px-5 py-3 text-sm text-coral-700" role="alert"><AlertTriangle className="h-5 w-5 shrink-0" /> {errMsg}</p>}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <form action={saveService} className="card space-y-5 p-6 sm:p-8">
          <div>
            <label className="label" htmlFor="title">Title <span className="text-coral-500">*</span></label>
            <input id="title" name="title" defaultValue={v.title} required minLength={2} maxLength={60} className="input" />
          </div>
          <div>
            <label className="label" htmlFor="content">Short description <span className="text-coral-500">*</span></label>
            <textarea id="content" name="content" defaultValue={v.content} required minLength={10} maxLength={300} rows={4} className="input resize-y" />
            <p className="mt-1 text-xs text-slate-500">Up to 300 characters.</p>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="buttonText">Button text <span className="text-coral-500">*</span></label>
              <input id="buttonText" name="buttonText" defaultValue={v.buttonText} required minLength={2} maxLength={30} className="input" />
            </div>
            <div>
              <label className="label" htmlFor="url">Website address <span className="text-coral-500">*</span></label>
              <input id="url" name="url" type="url" defaultValue={v.url} required maxLength={500} placeholder="https://retrobeatscbe.com" className="input" />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="image">Banner image (optional)</label>
            <input id="image" name="image" type="file" accept="image/jpeg,image/png,image/webp" className="input file:mr-3 file:rounded-full file:border-0 file:bg-navy-900 file:px-4 file:py-1.5 file:text-xs file:font-semibold file:text-white" />
            <p className="mt-1 text-xs text-slate-500">JPG, PNG or WebP, up to {MAX_PUBLIC_IMAGE_MB} MB. Choosing a new image replaces the old one.</p>
            {v.imageUrl && (
              <label className="mt-2 flex items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" name="removeImage" className="h-4 w-4 rounded border-navy-200 accent-navy-900" /> Remove the current image
              </label>
            )}
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" name="isActive" defaultChecked={v.isActive} className="h-4 w-4 rounded border-navy-200 accent-navy-900" /> Show this banner on the home page
          </label>
          <div className="flex flex-wrap gap-3">
            <button type="submit" className="btn-gold">Save</button>
            <a href={v.url} target="_blank" rel="noopener noreferrer" className="btn-outline"><ExternalLink className="h-4 w-4" /> Test the link</a>
          </div>
        </form>

        <aside aria-label="Preview">
          <p className="label">Preview (saved version)</p>
          <div className="relative overflow-hidden rounded-3xl bg-navy-gradient p-6 text-white shadow-premium">
            {v.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={v.imageUrl} alt="" className="mb-4 h-32 w-full rounded-xl object-cover" />
            ) : null}
            <h2 className="font-display text-xl !text-white">{v.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-white/80">{v.content}</p>
            <span className="btn-gold btn-sm mt-5 inline-flex">{v.buttonText} <ExternalLink className="h-3.5 w-3.5" /></span>
          </div>
          <p className="mt-3 text-xs text-slate-500">{v.isActive ? 'This banner is shown on the home page.' : 'This banner is hidden from the home page.'}</p>
        </aside>
      </div>
    </>
  );
}