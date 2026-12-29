import { randomUUID } from 'node:crypto';
import { MAX_UPLOAD_MB } from '@/lib/constants';
import { connectDB } from '@/lib/db';
import { SITE } from '@/lib/site-config';
import { PUBLIC_BUCKET, getSupabase } from '@/lib/supabase';
import SiteSettings from '@/models/SiteSettings';

/**
 * Server-only helpers for the PUBLIC image bucket and for the settings the CEO edits.
 * Upload errors are thrown as Error('IMAGE_EMPTY' | 'IMAGE_TYPE' | 'IMAGE_SIZE' | 'IMAGE_UPLOAD'),
 * which the CEO pages and routes turn into friendly messages.
 */

export const MAX_PUBLIC_IMAGE_MB = MAX_UPLOAD_MB;
const MAX_BYTES = MAX_PUBLIC_IMAGE_MB * 1024 * 1024;

// Folders are fixed words in our own code (banners, extra-service, branding). Anything else is a bug.
const FOLDER = /^[a-z0-9-]+(\/[a-z0-9-]+)*$/;

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...Array.from(b.slice(from, to)));

/** Decides the REAL type from the first bytes of the file. A renamed .exe is rejected. */
export async function sniffImage(file: Blob): Promise<{ ext: 'jpg' | 'png' | 'webp'; type: string } | null> {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    return { ext: 'png', type: 'image/png' };
  }
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return { ext: 'webp', type: 'image/webp' };
  return null; // SVG is not accepted on purpose: it can carry scripts
}

/** The public web address of a file in the public bucket. */
export function publicImageUrl(path: string): string {
  return getSupabase().storage.from(PUBLIC_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Saves one image in the public bucket as <folder>/<random>.<ext> and returns its web address and path. */
export async function uploadPublicImage(file: Blob, folder: string): Promise<{ url: string; path: string }> {
  if (!FOLDER.test(folder)) {
    console.error('[images] invalid upload folder:', folder);
    throw new Error('IMAGE_UPLOAD');
  }
  if (!file || typeof file.size !== 'number' || file.size === 0) throw new Error('IMAGE_EMPTY');
  if (file.size > MAX_BYTES) throw new Error('IMAGE_SIZE');

  const kind = await sniffImage(file);
  if (!kind) throw new Error('IMAGE_TYPE');

  // A new random name for every upload, so the long browser cache below can never show an old picture.
  const path = `${folder}/${randomUUID()}.${kind.ext}`;
  try {
    const storage = getSupabase().storage.from(PUBLIC_BUCKET);
    const { error } = await storage.upload(path, Buffer.from(await file.arrayBuffer()), {
      contentType: kind.type,
      cacheControl: '31536000',
      upsert: false,
    });
    if (error) throw error;
    return { url: storage.getPublicUrl(path).data.publicUrl, path };
  } catch (err) {
    console.error('[images] upload failed:', err);
    throw new Error('IMAGE_UPLOAD');
  }
}

/** Best effort. Never throws: a file that cannot be deleted is only logged. */
export async function removePublicImage(path?: string | null): Promise<void> {
  const p = (path ?? '').trim();
  if (!p || p.startsWith('/') || p.includes('..')) return;
  try {
    const { error } = await getSupabase().storage.from(PUBLIC_BUCKET).remove([p]);
    if (error) console.error('[images] could not delete', p, error.message);
  } catch (err) {
    console.error('[images] could not delete', p, err);
  }
}

/* ---------- saved site settings ---------- */
export interface SiteSettingsData {
  /** An uploaded logo (a full https address) or the default file path. */
  logoUrl: string;
  phones: string[];
  /** With the country code, for example 919791455877. */
  whatsapp: string;
  email: string;
  hours: string;
}

interface RawSettings {
  logoUrl?: string;
  phones?: string[];
  whatsapp?: string;
  email?: string;
  hours?: string;
}

const MOBILE = /^[6-9]\d{9}$/;
const WHATSAPP = /^91[6-9]\d{9}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const defaults = (): SiteSettingsData => ({
  logoUrl: SITE.logo.default,
  phones: [...SITE.contact.phones],
  whatsapp: SITE.contact.whatsapp,
  email: SITE.contact.email,
  hours: SITE.contact.hours,
});

/**
 * Whatever the CEO saved, with the values from site-config.ts filling every gap.
 * An empty or invalid saved value counts as "not set", so a half-filled record can never blank the website.
 * Never throws: if the database is unreachable, the defaults are returned.
 */
export async function getSiteSettings(): Promise<SiteSettingsData> {
  const base = defaults();
  try {
    await connectDB();
    const doc = await SiteSettings.findOne().select('logoUrl phones whatsapp email hours').lean<RawSettings | null>();
    if (!doc) return base;

    const phones = (doc.phones ?? []).filter((p) => MOBILE.test(p)).slice(0, 2);
    const whatsapp = (doc.whatsapp ?? '').replace(/\D/g, '');
    const email = (doc.email ?? '').trim().toLowerCase();
    const logo = (doc.logoUrl ?? '').trim();

    return {
      logoUrl: logo.startsWith('https://') ? logo : base.logoUrl,
      phones: phones.length > 0 ? phones : base.phones,
      whatsapp: WHATSAPP.test(whatsapp) ? whatsapp : base.whatsapp,
      email: EMAIL.test(email) ? email : base.email,
      hours: (doc.hours ?? '').trim().slice(0, 100) || base.hours,
    };
  } catch (err) {
    console.error('[images] could not load the site settings:', err);
    return base;
  }
}

/** The logo address for the header and footer: the CEO's upload, or /logo/logo.png. Never throws. */
export async function getLogoUrl(): Promise<string> {
  return (await getSiteSettings()).logoUrl;
}