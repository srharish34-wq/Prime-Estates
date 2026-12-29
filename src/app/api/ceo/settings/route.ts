import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { audit } from '@/lib/audit';
import { connectDB } from '@/lib/db';
import { MAX_PUBLIC_IMAGE_MB, getSiteSettings, removePublicImage, uploadPublicImage } from '@/lib/images';
import { rateLimit } from '@/lib/rate-limit';
import { requireApiRole, type ApiUser } from '@/lib/rbac';
import SiteSettings from '@/models/SiteSettings';

/**
 * CEO only. The logo and the contact details shown on every public page.
 *   GET   -> { settings: { logoUrl, hasCustomLogo, phones, whatsapp, email, hours } }
 *   PATCH -> JSON or multipart/form-data. Send only what you want to change:
 *            phones (1 or 2 mobile numbers: a list in JSON, or repeat the field in a form),
 *            whatsapp ('' clears it), email, hours ('' clears it),
 *            logo (image file) or removeLogo=true
 *            Answers { ok, settings }.
 * Errors are answered as { error, fieldErrors? }.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const MAX_JSON = 3_000;
const MAX_BYTES = MAX_PUBLIC_IMAGE_MB * 1024 * 1024;
const MOBILE = /^[6-9]\d{9}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

const IMAGE_PROBLEMS: Record<string, { status: number; message: string }> = {
  IMAGE_EMPTY: { status: 400, message: 'That image file is empty.' },
  IMAGE_TYPE: { status: 400, message: 'Only JPG, PNG or WebP images are allowed.' },
  IMAGE_SIZE: { status: 413, message: `The image is larger than ${MAX_PUBLIC_IMAGE_MB} MB.` },
  IMAGE_UPLOAD: { status: 500, message: 'The image could not be uploaded. Please try again.' },
};

/* ---------- helpers ---------- */
function fail(status: number, error: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  return NextResponse.json({ error, ...extra }, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

function sameSite(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    const host = new URL(origin).host;
    return [req.headers.get('host'), req.headers.get('x-forwarded-host')].includes(host);
  } catch {
    return false;
  }
}

async function ceoOnly(): Promise<ApiUser | NextResponse> {
  const user = await requireApiRole('CEO');
  return user ?? fail(401, 'Please log in again.');
}

function imageProblem(err: unknown): NextResponse {
  const p = (err instanceof Error && IMAGE_PROBLEMS[err.message]) || IMAGE_PROBLEMS.IMAGE_UPLOAD;
  return fail(p.status, p.message, { fieldErrors: { logo: p.message } });
}

const isFileLike = (v: FormDataEntryValue | null): v is File =>
  typeof v === 'object' && v !== null && typeof (v as Blob).arrayBuffer === 'function';

const truthy = (v: unknown) => v === true || v === 'true' || v === 'on' || v === '1' || v === 1;

function normalizePhone(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return d.slice(2);
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  return d;
}

function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/** Reads a JSON body or a multipart form (with an optional "logo" file). A repeated form field becomes a list. */
async function readInput(req: NextRequest): Promise<{ data: Record<string, unknown>; file: File | null } | NextResponse> {
  const type = (req.headers.get('content-type') ?? '').toLowerCase();

  if (type.includes('multipart/form-data')) {
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES + 200_000) return fail(413, `The image is larger than ${MAX_PUBLIC_IMAGE_MB} MB.`);
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return fail(400, 'Invalid upload.');
    }
    const data: Record<string, unknown> = {};
    let file: File | null = null;
    for (const [key, value] of form.entries()) {
      if (isFileLike(value)) {
        if (key === 'logo' && value.size > 0) file = value;
      } else if (key in data) {
        data[key] = Array.isArray(data[key]) ? [...(data[key] as unknown[]), value] : [data[key], value];
      } else {
        data[key] = value;
      }
    }
    return { data, file };
  }

  if (type.includes('application/json')) {
    if (Number(req.headers.get('content-length') ?? 0) > MAX_JSON) return fail(413, 'The request is too large.');
    const raw = await req.text();
    if (raw.length > MAX_JSON) return fail(413, 'The request is too large.');
    try {
      const body: unknown = JSON.parse(raw);
      if (typeof body !== 'object' || body === null || Array.isArray(body)) return fail(400, 'Invalid request.');
      return { data: body as Record<string, unknown>, file: null };
    } catch {
      return fail(400, 'Invalid request.');
    }
  }
  return fail(415, 'Unsupported request.');
}

async function currentSettings() {
  const [settings, doc] = await Promise.all([
    getSiteSettings(),
    SiteSettings.findOne().select('logoUrl').lean<{ logoUrl?: string } | null>(),
  ]);
  return { ...settings, hasCustomLogo: !!doc?.logoUrl };
}

/* ---------- validation (every field is optional, but each one that is sent must be valid) ---------- */
const schema = z.object({
  phones: z.preprocess(
    (v) => {
      if (v === undefined || v === null) return undefined;
      const out: string[] = [];
      for (const x of Array.isArray(v) ? v : [v]) {
        const n = typeof x === 'string' ? normalizePhone(x) : '';
        if (n && !out.includes(n)) out.push(n);
      }
      return out;
    },
    z.array(z.string().regex(MOBILE, 'Enter valid 10-digit mobile numbers.')).min(1, 'Enter at least one phone number.').max(2, 'You can save at most two phone numbers.').optional(),
  ),
  whatsapp: z.preprocess(
    (v) => (v === undefined || v === null ? undefined : typeof v === 'string' ? normalizePhone(v) : 'x'),
    z.string().refine((v) => v === '' || MOBILE.test(v), 'The WhatsApp number must be a valid 10-digit number.').optional(),
  ),
  email: z.preprocess(
    (v) => (v === undefined || v === null ? undefined : typeof v === 'string' ? v.trim().toLowerCase() : ''),
    z.string().max(120, 'The email is too long.').regex(EMAIL, 'Enter a valid email address.').optional(),
  ),
  hours: z.preprocess(
    (v) => (v === undefined || v === null ? undefined : typeof v === 'string' ? v.replace(CONTROL, '').trim() : ''),
    z.string().max(100, 'The business hours are too long (maximum 100 characters).').optional(),
  ),
  removeLogo: z.preprocess((v) => (v === undefined || v === null ? undefined : truthy(v)), z.boolean().optional()),
});

/* ---------- GET ---------- */
export async function GET() {
  try {
    const ceo = await ceoOnly();
    if (ceo instanceof NextResponse) return ceo;

    await connectDB();
    return NextResponse.json({ settings: await currentSettings() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/ceo/settings] GET failed:', err);
    return fail(500, 'Could not load the settings. Please try again.');
  }
}

/* ---------- PATCH ---------- */
export async function PATCH(req: NextRequest) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');
    const ceo = await ceoOnly();
    if (ceo instanceof NextResponse) return ceo;

    const limit = await rateLimit(`ceo-settings:${ceo.id}`, 60, 3600);
    if (!limit.ok) return fail(429, 'Too many changes. Please wait a while.', {}, { 'Retry-After': String(limit.retryAfter) });

    const input = await readInput(req);
    if (input instanceof NextResponse) return input;

    const parsed = schema.safeParse(input.data);
    if (!parsed.success) return fail(400, 'Please check the details and try again.', { fieldErrors: fieldErrorsOf(parsed.error) });
    const d = parsed.data;

    const contact: Record<string, unknown> = {};
    if (d.phones !== undefined) contact.phones = d.phones;
    if (d.whatsapp !== undefined) contact.whatsapp = d.whatsapp === '' ? '' : `91${d.whatsapp}`;
    if (d.email !== undefined) contact.email = d.email;
    if (d.hours !== undefined) contact.hours = d.hours;
    const set: Record<string, unknown> = { ...contact };

    await connectDB();
    const old = await SiteSettings.findOne().select('logoPath').lean<{ logoPath?: string } | null>();

    let newLogoPath = '';
    let logoRemoved = false;
    if (input.file) {
      try {
        const up = await uploadPublicImage(input.file, 'branding');
        set.logoUrl = up.url;
        set.logoPath = up.path;
        newLogoPath = up.path;
      } catch (err) {
        return imageProblem(err);
      }
    } else if (d.removeLogo) {
      set.logoUrl = '';
      set.logoPath = '';
      logoRemoved = true;
    }

    if (Object.keys(set).length === 0) return fail(400, 'There is nothing to change.');

    try {
      await SiteSettings.findOneAndUpdate({}, { $set: set }, { upsert: true, setDefaultsOnInsert: true });
    } catch (err) {
      await removePublicImage(newLogoPath); // do not leave an unused upload behind
      throw err;
    }
    if ((newLogoPath || logoRemoved) && old?.logoPath) await removePublicImage(old.logoPath);

    try {
      if (newLogoPath) await audit({ actorId: ceo.id, action: 'LOGO_UPDATED', entityType: 'SiteSettings', entityId: 'site' });
      if (logoRemoved) await audit({ actorId: ceo.id, action: 'LOGO_REMOVED', entityType: 'SiteSettings', entityId: 'site' });
      if (Object.keys(contact).length > 0) {
        await audit({ actorId: ceo.id, action: 'CONTACT_SETTINGS_UPDATED', entityType: 'SiteSettings', entityId: 'site', details: { fields: Object.keys(contact) } });
      }
    } catch (err) {
      console.error('[api/ceo/settings] audit failed:', err);
    }

    // The logo and phone numbers are in the header and footer of every public page.
    revalidatePath('/', 'layout');
    revalidatePath('/ceo/reviews-content');
    return NextResponse.json({ ok: true, settings: await currentSettings() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/ceo/settings] PATCH failed:', err);
    return fail(500, 'Could not save the settings. Please try again.');
  }
}