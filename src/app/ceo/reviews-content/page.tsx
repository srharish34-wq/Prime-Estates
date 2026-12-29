import type { Metadata } from 'next';
import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Eye, EyeOff, ImagePlus, Star, Trash2 } from 'lucide-react';
import { audit } from '@/lib/audit';
import { connectDB } from '@/lib/db';
import { MAX_PUBLIC_IMAGE_MB, getSiteSettings, removePublicImage, uploadPublicImage } from '@/lib/images';
import { requireCeo } from '@/lib/rbac';
import Review from '@/models/Review';
import SiteSettings from '@/models/SiteSettings';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Reviews & Content' };

const OBJECT_ID = /^[a-f\d]{24}$/i;
const NOTES = ['Bought a property', 'Sold a property', 'Joint venture', 'Other service'];
const IMAGE_ERRORS = ['IMAGE_EMPTY', 'IMAGE_TYPE', 'IMAGE_SIZE', 'IMAGE_UPLOAD'];
const TABS = [
  { key: 'pending', label: 'Waiting for approval' },
  { key: 'approved', label: 'Published' },
  { key: 'hidden', label: 'Hidden' },
];

type Search = { [key: string]: string | string[] | undefined };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const text = (v: FormDataEntryValue | null, max: number) => String(v ?? '').trim().slice(0, max);
const imageCode = (err: unknown) => (err instanceof Error && IMAGE_ERRORS.includes(err.message) ? err.message : 'IMAGE_UPLOAD');
const fmtDate = (d: Date | string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

function go(params: Record<string, string>, hash = ''): never {
  const u = new URL('/ceo/reviews-content', 'http://local');
  Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
  redirect(u.pathname + u.search + hash);
}
const refreshSite = () => {
  revalidatePath('/', 'layout'); // header, footer, logo and every public page
  revalidatePath('/ceo/reviews-content');
};

/* ---------- server actions ---------- */
async function reviewAction(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const id = text(formData.get('id'), 40);
  const to = text(formData.get('to'), 10);
  const tab = ['pending', 'approved', 'hidden'].includes(text(formData.get('tab'), 10)) ? text(formData.get('tab'), 10) : 'pending';
  if (!OBJECT_ID.test(id) || !['approve', 'hide', 'delete'].includes(to)) go({ tab, e: 'INVALID' }, '#reviews');

  await connectDB();
  let found: unknown;
  if (to === 'approve') found = await Review.findOneAndUpdate({ _id: id }, { $set: { isApproved: true, isHidden: false } }).select('_id').lean();
  else if (to === 'hide') found = await Review.findOneAndUpdate({ _id: id }, { $set: { isApproved: false, isHidden: true } }).select('_id').lean();
  else found = await Review.findOneAndDelete({ _id: id }).select('_id').lean();
  if (!found) go({ tab, e: 'NOT_FOUND' }, '#reviews');

  await audit({ actorId: ceo.id, action: `REVIEW_${to.toUpperCase()}`, entityType: 'Review', entityId: id });
  refreshSite();
  go({ tab, ok: to === 'approve' ? 'APPROVED' : to === 'hide' ? 'HIDDEN' : 'DELETED' }, '#reviews');
}

async function addReview(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const name = text(formData.get('name'), 60);
  const location = text(formData.get('location'), 60);
  const rating = Number(formData.get('rating'));
  const body = text(formData.get('text'), 600);
  const note = text(formData.get('note'), 40);

  if (name.length < 2) go({ e: 'R_NAME' }, '#add-review');
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) go({ e: 'R_RATING' }, '#add-review');
  if (body.length < 20) go({ e: 'R_TEXT' }, '#add-review');
  if (formData.get('permission') !== 'on') go({ e: 'R_PERMISSION' }, '#add-review');

  await connectDB();
  const created = await Review.create({
    name, location, rating, text: body, note: NOTES.includes(note) ? note : '', isApproved: true, isHidden: false, source: 'ceo',
  });
  await audit({ actorId: ceo.id, action: 'REVIEW_ADDED', entityType: 'Review', entityId: String(created._id) });
  refreshSite();
  go({ tab: 'approved', ok: 'ADDED' }, '#reviews');
}

async function uploadLogo(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const file = formData.get('logo');
  if (!(file instanceof File) || file.size === 0) go({ e: 'IMAGE_EMPTY' }, '#branding');

  await connectDB();
  const old = await SiteSettings.findOne().select('logoPath').lean<{ logoPath?: string } | null>();
  let uploaded: { url: string; path: string } | null = null;
  let code = '';
  try {
    uploaded = await uploadPublicImage(file, 'branding');
  } catch (err) {
    code = imageCode(err);
  }
  if (!uploaded) go({ e: code || 'IMAGE_UPLOAD' }, '#branding');

  await SiteSettings.findOneAndUpdate({}, { $set: { logoUrl: uploaded.url, logoPath: uploaded.path } }, { upsert: true, setDefaultsOnInsert: true });
  await removePublicImage(old?.logoPath);
  await audit({ actorId: ceo.id, action: 'LOGO_UPDATED', entityType: 'SiteSettings', entityId: 'site' });
  refreshSite();
  go({ ok: 'LOGO' }, '#branding');
}

async function removeLogo() {
  'use server';
  const ceo = await requireCeo();
  await connectDB();
  const old = await SiteSettings.findOne().select('logoPath').lean<{ logoPath?: string } | null>();
  await SiteSettings.findOneAndUpdate({}, { $set: { logoUrl: '', logoPath: '' } }, { upsert: true, setDefaultsOnInsert: true });
  await removePublicImage(old?.logoPath);
  await audit({ actorId: ceo.id, action: 'LOGO_REMOVED', entityType: 'SiteSettings', entityId: 'site' });
  refreshSite();
  go({ ok: 'LOGO_REMOVED' }, '#branding');
}

async function saveContact(formData: FormData) {
  'use server';
  const ceo = await requireCeo();
  const digits = (k: string) => text(formData.get(k), 20).replace(/\D/g, '').slice(-10);
  const phone1 = digits('phone1');
  const phone2 = digits('phone2');
  const whatsapp = digits('whatsapp');
  const email = text(formData.get('email'), 120).toLowerCase();
  const hours = text(formData.get('hours'), 100);

  const mobile = /^[6-9]\d{9}$/;
  if (!mobile.test(phone1)) go({ e: 'C_PHONE1' }, '#contact');
  if (phone2 && !mobile.test(phone2)) go({ e: 'C_PHONE2' }, '#contact');
  if (whatsapp && !mobile.test(whatsapp)) go({ e: 'C_WHATSAPP' }, '#contact');
  if (!validEmail(email)) go({ e: 'C_EMAIL' }, '#contact');

  await connectDB();
  await SiteSettings.findOneAndUpdate(
    {},
    { $set: { phones: [phone1, phone2].filter(Boolean), whatsapp: whatsapp ? `91${whatsapp}` : '', email, hours } },
    { upsert: true, setDefaultsOnInsert: true },
  );
  await audit({ actorId: ceo.id, action: 'CONTACT_SETTINGS_UPDATED', entityType: 'SiteSettings', entityId: 'site' });
  refreshSite();
  go({ ok: 'CONTACT' }, '#contact');
}

/* ---------- page ---------- */
const OK: Record<string, string> = {
  APPROVED: 'Review published on the website.', HIDDEN: 'Review hidden.', DELETED: 'Review deleted.', ADDED: 'Review added and published.',
  LOGO: 'Logo updated. It now shows on the website.', LOGO_REMOVED: 'Logo removed. The default logo is used again.', CONTACT: 'Contact details saved.',
};
const ERR: Record<string, string> = {
  INVALID: 'That request was not valid.', NOT_FOUND: 'That review could not be found.',
  R_NAME: 'Please enter the reviewer name.', R_RATING: 'Please choose a rating from 1 to 5.', R_TEXT: 'The review must be at least 20 characters.',
  R_PERMISSION: 'Please confirm that the reviewer gave permission to publish their words.',
  IMAGE_EMPTY: 'Please choose an image.', IMAGE_TYPE: 'Only JPG, PNG or WebP images are allowed.',
  IMAGE_SIZE: `The image is larger than ${MAX_PUBLIC_IMAGE_MB} MB.`, IMAGE_UPLOAD: 'The image could not be uploaded. Please try again.',
  C_PHONE1: 'Enter a valid 10-digit main phone number.', C_PHONE2: 'The second phone must be a valid 10-digit number.',
  C_WHATSAPP: 'The WhatsApp number must be a valid 10-digit number.', C_EMAIL: 'Enter a valid email address.',
};

interface ReviewRow {
  _id: { toString(): string };
  name: string;
  location?: string;
  rating?: number;
  text: string;
  note?: string;
  source?: string;
  createdAt: Date;
}

export default async function ReviewsContentPage({ searchParams }: { searchParams: Search }) {
  await requireCeo();
  await connectDB();

  const tabRaw = one(searchParams.tab);
  const tab = ['pending', 'approved', 'hidden'].includes(tabRaw) ? tabRaw : 'pending';
  const filters: Record<string, Record<string, unknown>> = {
    pending: { isApproved: { $ne: true }, isHidden: { $ne: true } },
    approved: { isApproved: true },
    hidden: { isHidden: true },
  };

  const [reviews, pendingN, approvedN, hiddenN, settings] = await Promise.all([
    Review.find(filters[tab]).sort({ createdAt: -1 }).limit(50).lean<ReviewRow[]>(),
    Review.countDocuments(filters.pending),
    Review.countDocuments(filters.approved),
    Review.countDocuments(filters.hidden),
    getSiteSettings(),
  ]);
  const counts: Record<string, number> = { pending: pendingN, approved: approvedN, hidden: hiddenN };

  const okMsg = OK[one(searchParams.ok)];
  const errMsg = ERR[one(searchParams.e)];

  return (
    <>
      <div className="mb-8">
        <h1 className="font-display text-3xl">Reviews &amp; content</h1>
        <p className="mt-1 text-sm text-slate-600">Approve client reviews, upload your logo and keep your contact details up to date.</p>
        <nav className="mt-3 flex flex-wrap gap-4 text-xs font-semibold text-navy-800">
          <a href="#reviews" className="hover:underline">Reviews</a><a href="#add-review" className="hover:underline">Add a review</a>
          <a href="#branding" className="hover:underline">Logo</a><a href="#contact" className="hover:underline">Contact details</a>
        </nav>
      </div>

      {okMsg && <p className="mb-6 flex items-center gap-3 rounded-2xl border border-teal-500/30 bg-teal-500/5 px-5 py-3 text-sm text-teal-700" role="status"><CheckCircle2 className="h-5 w-5 shrink-0" /> {okMsg}</p>}
      {errMsg && <p className="mb-6 flex items-center gap-3 rounded-2xl border border-coral-500/40 bg-coral-500/10 px-5 py-3 text-sm text-coral-700" role="alert"><AlertTriangle className="h-5 w-5 shrink-0" /> {errMsg}</p>}

      {/* Moderation */}
      <section id="reviews" className="scroll-mt-6" aria-label="Review moderation">
        <h2 className="font-display text-2xl">Client reviews</h2>
        <nav aria-label="Review status" className="mt-4 flex flex-wrap gap-2">
          {TABS.map((t) => (
            <Link key={t.key} href={`/ceo/reviews-content?tab=${t.key}#reviews`} aria-current={tab === t.key ? 'page' : undefined}
              className={`rounded-full px-4 py-2 text-xs font-semibold transition ${tab === t.key ? 'bg-navy-900 text-white shadow-card' : 'bg-white text-navy-800 hover:bg-navy-50'}`}>
              {t.label} <span className="ml-1 opacity-70">{counts[t.key]}</span>
            </Link>
          ))}
        </nav>

        {reviews.length === 0 ? (
          <p className="card mt-5 px-6 py-12 text-center text-sm text-slate-600">No reviews in this list.</p>
        ) : (
          <ul className="mt-5 space-y-4">
            {reviews.map((r) => {
              const id = r._id.toString();
              const rating = Math.min(5, Math.max(1, Math.round(r.rating ?? 5)));
              return (
                <li key={id} className="card p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-navy-900">{r.name}{r.location ? <span className="font-normal text-slate-500"> | {r.location}</span> : null}</p>
                      <p className="mt-1 flex items-center gap-1" role="img" aria-label={`${rating} out of 5 stars`}>
                        {[1, 2, 3, 4, 5].map((n) => <Star key={n} aria-hidden="true" className={`h-4 w-4 ${n <= rating ? 'fill-gold-500 text-gold-500' : 'text-navy-200'}`} />)}
                        <span className="ml-2 text-xs text-slate-500">{fmtDate(r.createdAt)}{r.source === 'ceo' ? ' | Added by you' : ''}</span>
                      </p>
                    </div>
                    {r.note ? <span className="badge bg-navy-50 text-navy-700">{r.note}</span> : null}
                  </div>
                  <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-600">{r.text}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {tab !== 'approved' && (
                      <form action={reviewAction}><input type="hidden" name="id" value={id} /><input type="hidden" name="to" value="approve" /><input type="hidden" name="tab" value={tab} />
                        <button type="submit" className="btn bg-emerald-600 px-4 py-2 text-xs text-white hover:bg-emerald-700"><Eye className="h-4 w-4" /> Publish</button></form>
                    )}
                    {tab !== 'hidden' && (
                      <form action={reviewAction}><input type="hidden" name="id" value={id} /><input type="hidden" name="to" value="hide" /><input type="hidden" name="tab" value={tab} />
                        <button type="submit" className="btn-outline btn-sm"><EyeOff className="h-4 w-4" /> Hide</button></form>
                    )}
                    <details className="rounded-xl border border-coral-500/30 px-3 py-1.5">
                      <summary className="cursor-pointer text-xs font-semibold text-coral-700">Delete</summary>
                      <form action={reviewAction} className="mt-2 pb-1"><input type="hidden" name="id" value={id} /><input type="hidden" name="to" value="delete" /><input type="hidden" name="tab" value={tab} />
                        <button type="submit" className="btn-danger btn-sm"><Trash2 className="h-4 w-4" /> Yes, delete</button></form>
                    </details>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Add a real review */}
      <section id="add-review" className="card mt-10 scroll-mt-6 p-6 sm:p-8" aria-label="Add a review">
        <h2 className="font-display text-xl">Add a review you received</h2>
        <p className="mt-2 rounded-xl bg-gold-50 px-4 py-3 text-xs leading-relaxed text-gold-900">
          Only add real feedback from real clients, in their own words, with their permission (for example a WhatsApp message or a letter). Invented reviews, or reviews under a client company&apos;s name without their agreement, can break consumer-protection rules and harm your reputation.
        </p>
        <form action={addReview} className="mt-5 grid gap-4 sm:grid-cols-2">
          <div><label className="label" htmlFor="r-name">Client name <span className="text-coral-500">*</span></label><input id="r-name" name="name" required minLength={2} maxLength={60} className="input" /></div>
          <div><label className="label" htmlFor="r-loc">City or company (optional)</label><input id="r-loc" name="location" maxLength={60} className="input" /></div>
          <div>
            <label className="label" htmlFor="r-rating">Rating <span className="text-coral-500">*</span></label>
            <select id="r-rating" name="rating" defaultValue="5" className="input">{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} {n === 1 ? 'star' : 'stars'}</option>)}</select>
          </div>
          <div>
            <label className="label" htmlFor="r-note">What did they do with you? (optional)</label>
            <select id="r-note" name="note" defaultValue="" className="input"><option value="">Not shown</option>{NOTES.map((n) => <option key={n} value={n}>{n}</option>)}</select>
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="r-text">Review text <span className="text-coral-500">*</span></label>
            <textarea id="r-text" name="text" required minLength={20} maxLength={600} rows={4} className="input resize-y" />
          </div>
          <label className="flex items-start gap-2 text-sm text-slate-600 sm:col-span-2">
            <input type="checkbox" name="permission" required className="mt-1 h-4 w-4 rounded border-navy-200 accent-navy-900" /> This client gave permission to publish these words on the website.
          </label>
          <div className="sm:col-span-2"><button type="submit" className="btn-gold">Publish review</button></div>
        </form>
      </section>

      {/* Logo */}
      <section id="branding" className="card mt-10 scroll-mt-6 p-6 sm:p-8" aria-label="Logo">
        <h2 className="font-display text-xl">Logo</h2>
        <div className="mt-5 grid gap-6 sm:grid-cols-[260px_1fr]">
          <div className="flex h-36 items-center justify-center rounded-2xl border border-navy-100 bg-mist p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={settings.logoUrl} alt="Current logo" className="max-h-full max-w-full object-contain" />
          </div>
          <div>
            <form action={uploadLogo} className="space-y-3">
              <label className="label" htmlFor="logo">Upload a new logo</label>
              <input id="logo" name="logo" type="file" accept="image/jpeg,image/png,image/webp" required className="input file:mr-3 file:rounded-full file:border-0 file:bg-navy-900 file:px-4 file:py-1.5 file:text-xs file:font-semibold file:text-white" />
              <p className="text-xs text-slate-500">PNG with a transparent background looks best. Up to {MAX_PUBLIC_IMAGE_MB} MB. Wide logos (about 4:1) fit the header best.</p>
              <button type="submit" className="btn-primary btn-sm"><ImagePlus className="h-4 w-4" /> Upload logo</button>
            </form>
            <form action={removeLogo} className="mt-4"><button type="submit" className="text-xs font-semibold text-coral-600 underline-offset-4 hover:underline">Remove my logo and use the default</button></form>
          </div>
        </div>
      </section>

      {/* Contact details */}
      <section id="contact" className="card mt-10 scroll-mt-6 p-6 sm:p-8" aria-label="Contact details">
        <h2 className="font-display text-xl">Contact details and business hours</h2>
        <form action={saveContact} className="mt-5 grid gap-4 sm:grid-cols-2">
          <div><label className="label" htmlFor="c-p1">Main phone <span className="text-coral-500">*</span></label><input id="c-p1" name="phone1" defaultValue={settings.phones[0] ?? ''} required inputMode="tel" className="input" /></div>
          <div><label className="label" htmlFor="c-p2">Second phone (optional)</label><input id="c-p2" name="phone2" defaultValue={settings.phones[1] ?? ''} inputMode="tel" className="input" /></div>
          <div><label className="label" htmlFor="c-wa">WhatsApp number</label><input id="c-wa" name="whatsapp" defaultValue={settings.whatsapp.slice(-10)} inputMode="tel" className="input" /></div>
          <div><label className="label" htmlFor="c-em">Email <span className="text-coral-500">*</span></label><input id="c-em" name="email" type="email" defaultValue={settings.email} required maxLength={120} className="input" /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="c-h">Business hours</label><input id="c-h" name="hours" defaultValue={settings.hours} maxLength={100} placeholder="For example: Mon - Sat, 9:30 AM - 6:30 PM" className="input" /></div>
          <div className="sm:col-span-2"><button type="submit" className="btn-gold">Save contact details</button></div>
        </form>
      </section>
    </>
  );
}