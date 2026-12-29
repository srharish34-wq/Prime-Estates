import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { audit } from '@/lib/audit';
import { connectDB } from '@/lib/db';
import { MAX_PUBLIC_IMAGE_MB, removePublicImage, uploadPublicImage } from '@/lib/images';
import { rateLimit } from '@/lib/rate-limit';
import { requireApiRole, type ApiUser } from '@/lib/rbac';
import { EXTRA_SERVICE_DEFAULT } from '@/lib/site-config';
import ExtraService from '@/models/ExtraService';

/**
 * CEO only. The ONE extra-service banner on the home page.
 *   GET   -> { service: { title, content, imageUrl, buttonText, url, isActive } }
 *   PATCH -> JSON or multipart/form-data. Send only the fields you want to change:
 *            title, content, buttonText, url (full https address), isActive, removeImage, image (file)
 *            Answers { ok, service }.
 * To hide the banner send isActive=false. A multipart form that leaves isActive out changes nothing.
 * Errors are answered as { error, fieldErrors? }.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const MAX_JSON = 3_000;
const MAX_BYTES = MAX_PUBLIC_IMAGE_MB * 1024 * 1024;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const URL_MESSAGE = 'Enter the full website address starting with https:// (for example https://retrobeatscbe.com).';

interface Raw {
  title?: string;
  content?: string;
  imageUrl?: string;
  buttonText?: string;
  url?: string;
  isActive?: boolean;
}

const IMAGE_PROBLEMS: Record<string, { status: number; message: string }> = {
  IMAGE_EMPTY: { status: 400, message: 'That image file is empty.' },
  IMAGE_TYPE: { status: 400, message: 'Only JPG, PNG or WebP images are allowed.' },
  IMAGE_SIZE: { status: 413, message: `The image is larger than ${MAX_PUBLIC_IMAGE_MB} MB. Please choose a smaller one.` },
  IMAGE_UPLOAD: { status: 500, message: 'The image could not be uploaded. Please try again.' },
};

/* ---------- helpers ---------- */
function fail(status: number, error: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  return NextResponse.json({ error, ...extra }, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

/** A cross-site request always carries an Origin header. If it is not this site, refuse. */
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

/** The caller must be an active CEO right now (checked in the database, not just the login cookie). */
async function ceoOnly(): Promise<ApiUser | NextResponse> {
  const user = await requireApiRole('CEO');
  return user ?? fail(401, 'Please log in again.');
}

function imageProblem(err: unknown): NextResponse {
  const p = (err instanceof Error && IMAGE_PROBLEMS[err.message]) || IMAGE_PROBLEMS.IMAGE_UPLOAD;
  return fail(p.status, p.message, { fieldErrors: { image: p.message } });
}

const isFileLike = (v: FormDataEntryValue | null): v is File =>
  typeof v === 'object' && v !== null && typeof (v as Blob).arrayBuffer === 'function';

const truthy = (v: unknown) => v === true || v === 'true' || v === 'on' || v === '1' || v === 1;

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

function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/** Reads a JSON body or a multipart form (with an optional "image" file) into one shape. */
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
        if (key === 'image' && value.size > 0) file = value;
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

/** What the website shows. Until the CEO saves once, the defaults from site-config.ts are used. */
function toService(d: Raw | null) {
  return {
    title: d?.title || EXTRA_SERVICE_DEFAULT.title,
    content: d?.content || EXTRA_SERVICE_DEFAULT.content,
    imageUrl: d?.imageUrl ?? '',
    buttonText: d?.buttonText || EXTRA_SERVICE_DEFAULT.buttonText,
    url: d?.url || EXTRA_SERVICE_DEFAULT.url,
    isActive: d ? d.isActive !== false : EXTRA_SERVICE_DEFAULT.isActive,
  };
}

/* ---------- validation (every field is optional, but each one that is sent must be valid) ---------- */
const text = (min: number, max: number, minMsg: string, maxMsg: string) =>
  z.preprocess(
    (v) => (v === undefined || v === null ? undefined : typeof v === 'string' ? v.replace(CONTROL, '').trim() : ''),
    z.string().min(min, minMsg).max(max, maxMsg).optional(),
  );
const flag = z.preprocess((v) => (v === undefined || v === null ? undefined : truthy(v)), z.boolean().optional());

const schema = z.object({
  title: text(2, 60, 'Please enter a title (at least 2 characters).', 'The title is too long (maximum 60 characters).'),
  content: text(10, 300, 'Please write a short description (at least 10 characters).', 'The description is too long (maximum 300 characters).'),
  buttonText: text(2, 30, 'Please enter the button text.', 'The button text is too long (maximum 30 characters).'),
  url: z.preprocess(
    (v) => (v === undefined || v === null ? undefined : typeof v === 'string' ? v.trim() : ''),
    z.string().max(500, 'The address is too long.').refine((v) => cleanUrl(v) !== null, URL_MESSAGE).optional(),
  ),
  isActive: flag,
  removeImage: flag,
});

/* ---------- GET ---------- */
export async function GET() {
  try {
    const ceo = await ceoOnly();
    if (ceo instanceof NextResponse) return ceo;

    await connectDB();
    const doc = await ExtraService.findOne().lean<Raw | null>();
    return NextResponse.json({ service: toService(doc) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/ceo/extra-service] GET failed:', err);
    return fail(500, 'Could not load the extra service. Please try again.');
  }
}

/* ---------- PATCH ---------- */
export async function PATCH(req: NextRequest) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');
    const ceo = await ceoOnly();
    if (ceo instanceof NextResponse) return ceo;

    const limit = await rateLimit(`ceo-extra:${ceo.id}`, 60, 3600);
    if (!limit.ok) return fail(429, 'Too many changes. Please wait a while.', {}, { 'Retry-After': String(limit.retryAfter) });

    const input = await readInput(req);
    if (input instanceof NextResponse) return input;

    const parsed = schema.safeParse(input.data);
    if (!parsed.success) return fail(400, 'Please check the details and try again.', { fieldErrors: fieldErrorsOf(parsed.error) });
    const d = parsed.data;

    const set: Record<string, unknown> = {};
    if (d.title !== undefined) set.title = d.title;
    if (d.content !== undefined) set.content = d.content;
    if (d.buttonText !== undefined) set.buttonText = d.buttonText;
    if (d.url !== undefined) set.url = cleanUrl(d.url);
    if (d.isActive !== undefined) set.isActive = d.isActive;

    await connectDB();
    const old = await ExtraService.findOne().select('imagePath').lean<{ imagePath?: string } | null>();

    let newPath = '';
    if (input.file) {
      try {
        const up = await uploadPublicImage(input.file, 'extra-service');
        set.imageUrl = up.url;
        set.imagePath = up.path;
        newPath = up.path;
      } catch (err) {
        return imageProblem(err);
      }
    } else if (d.removeImage) {
      set.imageUrl = '';
      set.imagePath = '';
    }

    if (Object.keys(set).length === 0) return fail(400, 'There is nothing to change.');

    // When the very first save creates the record, anything not sent gets the default.
    const defaults: Record<string, unknown> = {
      title: EXTRA_SERVICE_DEFAULT.title,
      content: EXTRA_SERVICE_DEFAULT.content,
      buttonText: EXTRA_SERVICE_DEFAULT.buttonText,
      url: EXTRA_SERVICE_DEFAULT.url,
      isActive: EXTRA_SERVICE_DEFAULT.isActive,
    };
    const insert: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(defaults)) if (!(key in set)) insert[key] = value;
    const update: Record<string, unknown> = { $set: set };
    if (Object.keys(insert).length > 0) update.$setOnInsert = insert;

    let saved: Raw | null;
    try {
      saved = await ExtraService.findOneAndUpdate({}, update, { upsert: true, new: true }).lean<Raw | null>();
    } catch (err) {
      await removePublicImage(newPath); // do not leave an unused upload behind
      throw err;
    }
    if ((newPath || d.removeImage) && old?.imagePath) await removePublicImage(old.imagePath);

    try {
      await audit({
        actorId: ceo.id,
        action: 'EXTRA_SERVICE_UPDATED',
        entityType: 'ExtraService',
        entityId: 'extra-service',
        details: { fields: Object.keys(set), url: set.url ?? undefined, isActive: set.isActive ?? undefined },
      });
    } catch (err) {
      console.error('[api/ceo/extra-service] audit failed:', err);
    }

    revalidatePath('/');
    revalidatePath('/ceo/extra-service');
    return NextResponse.json({ ok: true, service: toService(saved) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/ceo/extra-service] PATCH failed:', err);
    return fail(500, 'Could not save the extra service. Please try again.');
  }
}