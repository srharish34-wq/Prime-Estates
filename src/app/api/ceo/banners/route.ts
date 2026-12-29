import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { audit } from '@/lib/audit';
import { connectDB } from '@/lib/db';
import { MAX_PUBLIC_IMAGE_MB, removePublicImage, uploadPublicImage } from '@/lib/images';
import { rateLimit } from '@/lib/rate-limit';
import { requireApiRole, type ApiUser } from '@/lib/rbac';
import Banner from '@/models/Banner';

/**
 * CEO only. The big slider on the home page. At most 25 slides.
 *   GET    -> { items, max }
 *   POST   -> add a slide.    multipart/form-data { image, headline, subheadline, buttonText, link, isActive }   -> 201 { banner }
 *   PATCH  -> JSON or multipart, by "action":
 *               update     { id, headline?, subheadline?, buttonText?, link?, isActive?, image? (multipart only) }
 *               setActive  { id, active }
 *               move       { id, direction: 'up' | 'down' }
 *               reorder    { ids: [every slide id, in the new order] }
 *   DELETE -> /api/ceo/banners?id=<slide id>
 * Errors are answered as { error, fieldErrors? }.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const MAX_SLIDES = 25;
const MAX_JSON = 5_000;
const MAX_BYTES = MAX_PUBLIC_IMAGE_MB * 1024 * 1024;
const OBJECT_ID = /^[a-f\d]{24}$/i;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

type Id = { toString(): string };
interface Slide {
  _id: Id;
  imageUrl?: string;
  headline?: string;
  subheadline?: string;
  buttonText?: string;
  link?: string;
  isActive?: boolean;
  order?: number;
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

async function writeGuard(req: NextRequest): Promise<ApiUser | NextResponse> {
  if (!sameSite(req)) return fail(403, 'This request was not allowed.');
  const ceo = await ceoOnly();
  if (ceo instanceof NextResponse) return ceo;
  const limit = await rateLimit(`ceo-banners:${ceo.id}`, 120, 3600);
  if (!limit.ok) return fail(429, 'Too many changes. Please wait a while.', {}, { 'Retry-After': String(limit.retryAfter) });
  return ceo;
}

function imageProblem(err: unknown): NextResponse {
  const known = err instanceof Error ? IMAGE_PROBLEMS[err.message] : undefined;
  const p = known ?? IMAGE_PROBLEMS.IMAGE_UPLOAD;
  return fail(p.status, p.message, { fieldErrors: { image: p.message } });
}

const isFileLike = (v: FormDataEntryValue | null): v is File =>
  typeof v === 'object' && v !== null && typeof (v as Blob).arrayBuffer === 'function';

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

const refresh = () => {
  revalidatePath('/');
  revalidatePath('/ceo/banners');
};

const toItem = (s: Slide) => ({
  id: s._id.toString(),
  imageUrl: s.imageUrl ?? '',
  headline: s.headline ?? '',
  subheadline: s.subheadline ?? '',
  buttonText: s.buttonText ?? '',
  link: s.link ?? '',
  isActive: s.isActive !== false,
  order: s.order ?? 0,
});

async function resequence(ids: string[]) {
  if (ids.length === 0) return;
  await Banner.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { $set: { order: i } } } })));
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

/* ---------- validation ---------- */
const truthy = (v: unknown) => v === true || v === 'true' || v === 'on' || v === '1' || v === 1;
const optText = (max: number, msg: string) =>
  z.preprocess((v) => (v === undefined || v === null ? undefined : typeof v === 'string' ? v.replace(CONTROL, '').trim() : ''), z.string().max(max, msg).optional());

const fieldsSchema = z.object({
  headline: optText(80, 'The headline is too long (maximum 80 characters).'),
  subheadline: optText(160, 'The small text is too long (maximum 160 characters).'),
  buttonText: optText(30, 'The button text is too long (maximum 30 characters).'),
  link: optText(500, 'The link is too long.'),
  isActive: z.preprocess((v) => (v === undefined || v === null ? undefined : truthy(v)), z.boolean().optional()),
});

function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

const LINK_MESSAGE = 'The link must start with / (a page on this site) or be a full https:// address.';

/* ---------- GET ---------- */
export async function GET() {
  try {
    const ceo = await ceoOnly();
    if (ceo instanceof NextResponse) return ceo;

    await connectDB();
    const slides = await Banner.find().sort({ order: 1, createdAt: 1 }).lean<Slide[]>();
    return NextResponse.json({ items: slides.map(toItem), max: MAX_SLIDES }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/ceo/banners] GET failed:', err);
    return fail(500, 'Could not load the slides. Please try again.');
  }
}

/* ---------- POST: add a slide ---------- */
export async function POST(req: NextRequest) {
  try {
    const ceo = await writeGuard(req);
    if (ceo instanceof NextResponse) return ceo;

    const input = await readInput(req);
    if (input instanceof NextResponse) return input;
    if (!input.file) return fail(400, 'Please choose an image.', { fieldErrors: { image: 'Please choose an image.' } });

    const parsed = fieldsSchema.safeParse(input.data);
    if (!parsed.success) return fail(400, 'Please check the details and try again.', { fieldErrors: fieldErrorsOf(parsed.error) });

    const link = cleanLink(parsed.data.link ?? '');
    if (link === null) return fail(400, LINK_MESSAGE, { fieldErrors: { link: LINK_MESSAGE } });
    let buttonText = parsed.data.buttonText ?? '';
    if (link && !buttonText) buttonText = 'Learn more';

    await connectDB();
    if ((await Banner.countDocuments()) >= MAX_SLIDES) return fail(409, `You can have at most ${MAX_SLIDES} slides. Delete one to add another.`);

    let uploaded: { url: string; path: string };
    try {
      uploaded = await uploadPublicImage(input.file, 'banners');
    } catch (err) {
      return imageProblem(err);
    }

    const last = await Banner.findOne().sort({ order: -1 }).select('order').lean<{ order?: number } | null>();
    const created = await Banner.create({
      imageUrl: uploaded.url,
      imagePath: uploaded.path,
      headline: parsed.data.headline ?? '',
      subheadline: parsed.data.subheadline ?? '',
      buttonText,
      link,
      isActive: parsed.data.isActive ?? true,
      order: (last?.order ?? -1) + 1,
    });

    // Two people adding at the same moment could both pass the check above. Undo if the limit was crossed.
    if ((await Banner.countDocuments()) > MAX_SLIDES) {
      await Banner.deleteOne({ _id: created._id });
      await removePublicImage(uploaded.path);
      return fail(409, `You can have at most ${MAX_SLIDES} slides. Delete one to add another.`);
    }

    try {
      await audit({ actorId: ceo.id, action: 'BANNER_ADDED', entityType: 'Banner', entityId: String(created._id) });
    } catch (err) {
      console.error('[api/ceo/banners] audit failed:', err);
    }
    refresh();

    return NextResponse.json(
      {
        banner: toItem({
          _id: created._id as Id,
          imageUrl: uploaded.url,
          headline: parsed.data.headline ?? '',
          subheadline: parsed.data.subheadline ?? '',
          buttonText,
          link,
          isActive: parsed.data.isActive ?? true,
          order: (last?.order ?? -1) + 1,
        }),
      },
      { status: 201, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    console.error('[api/ceo/banners] POST failed:', err);
    return fail(500, 'Could not add the slide. Please try again.');
  }
}

/* ---------- PATCH: update, show or hide, move, reorder ---------- */
export async function PATCH(req: NextRequest) {
  try {
    const ceo = await writeGuard(req);
    if (ceo instanceof NextResponse) return ceo;

    const input = await readInput(req);
    if (input instanceof NextResponse) return input;
    const { data, file } = input;

    const action = String(data.action ?? '');
    const id = String(data.id ?? '');

    await connectDB();

    if (action === 'reorder') {
      const ids = data.ids;
      if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string' || !OBJECT_ID.test(x))) return fail(400, 'ids must be a list of slide ids.');
      const all = await Banner.find().select('_id').lean<{ _id: Id }[]>();
      const have = new Set(all.map((b) => b._id.toString()));
      const want = new Set(ids as string[]);
      // Every slide must appear exactly once, otherwise a slide could be lost.
      if (want.size !== ids.length || want.size !== have.size || ![...want].every((x) => have.has(x))) {
        return fail(400, 'The list must contain every slide exactly once.');
      }
      await resequence(ids as string[]);
      refresh();
      return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (!OBJECT_ID.test(id)) return fail(400, 'That slide is not valid.');

    if (action === 'move') {
      const direction = data.direction === 'up' ? -1 : data.direction === 'down' ? 1 : 0;
      if (!direction) return fail(400, 'direction must be "up" or "down".');
      const all = await Banner.find().sort({ order: 1, createdAt: 1 }).select('_id').lean<{ _id: Id }[]>();
      const ids = all.map((b) => b._id.toString());
      const i = ids.indexOf(id);
      if (i < 0) return fail(404, 'Slide not found.');
      const j = i + direction;
      if (j >= 0 && j < ids.length) {
        [ids[i], ids[j]] = [ids[j], ids[i]];
        await resequence(ids);
      }
      refresh();
      return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (action === 'setActive') {
      if (data.active === undefined) return fail(400, 'active must be true or false.');
      const active = truthy(data.active);
      const done = await Banner.findOneAndUpdate({ _id: id }, { $set: { isActive: active } }).select('_id').lean();
      if (!done) return fail(404, 'Slide not found.');
      await audit({ actorId: ceo.id, action: active ? 'BANNER_SHOWN' : 'BANNER_HIDDEN', entityType: 'Banner', entityId: id });
      refresh();
      return NextResponse.json({ ok: true, isActive: active }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (action === 'update') {
      const parsed = fieldsSchema.safeParse(data);
      if (!parsed.success) return fail(400, 'Please check the details and try again.', { fieldErrors: fieldErrorsOf(parsed.error) });
      const d = parsed.data;

      const set: Record<string, unknown> = {};
      if (d.headline !== undefined) set.headline = d.headline;
      if (d.subheadline !== undefined) set.subheadline = d.subheadline;
      if (d.isActive !== undefined) set.isActive = d.isActive;
      if (d.link !== undefined) {
        const link = cleanLink(d.link);
        if (link === null) return fail(400, LINK_MESSAGE, { fieldErrors: { link: LINK_MESSAGE } });
        set.link = link;
        // A link needs a button, so a missing button text gets a default.
        if (link && d.buttonText === undefined) {
          const current = await Banner.findById(id).select('buttonText').lean<{ buttonText?: string } | null>();
          if (!current?.buttonText) set.buttonText = 'Learn more';
        }
      }
      if (d.buttonText !== undefined) set.buttonText = d.buttonText || (set.link ? 'Learn more' : '');

      let newPath = '';
      if (file) {
        try {
          const up = await uploadPublicImage(file, 'banners');
          set.imageUrl = up.url;
          set.imagePath = up.path;
          newPath = up.path;
        } catch (err) {
          return imageProblem(err);
        }
      }
      if (Object.keys(set).length === 0) return fail(400, 'There is nothing to change.');

      const before = await Banner.findOneAndUpdate({ _id: id }, { $set: set }).select('imagePath').lean<{ imagePath?: string } | null>();
      if (!before) {
        await removePublicImage(newPath); // the slide was deleted meanwhile, so drop the new upload
        return fail(404, 'Slide not found.');
      }
      if (newPath) await removePublicImage(before.imagePath);

      await audit({ actorId: ceo.id, action: 'BANNER_UPDATED', entityType: 'Banner', entityId: id });
      refresh();
      const slide = await Banner.findById(id).lean<Slide | null>();
      return NextResponse.json({ ok: true, banner: slide ? toItem(slide) : null }, { headers: { 'Cache-Control': 'no-store' } });
    }

    return fail(400, 'action must be update, setActive, move or reorder.');
  } catch (err) {
    console.error('[api/ceo/banners] PATCH failed:', err);
    return fail(500, 'Could not save the change. Please try again.');
  }
}

/* ---------- DELETE ---------- */
export async function DELETE(req: NextRequest) {
  try {
    const ceo = await writeGuard(req);
    if (ceo instanceof NextResponse) return ceo;

    const id = (req.nextUrl.searchParams.get('id') ?? '').trim();
    if (!OBJECT_ID.test(id)) return fail(400, 'That slide is not valid.');

    await connectDB();
    const gone = await Banner.findOneAndDelete({ _id: id }).select('imagePath').lean<{ imagePath?: string } | null>();
    if (!gone) return fail(404, 'Slide not found.');

    await removePublicImage(gone.imagePath);
    await audit({ actorId: ceo.id, action: 'BANNER_DELETED', entityType: 'Banner', entityId: id });
    refresh();
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/ceo/banners] DELETE failed:', err);
    return fail(500, 'Could not delete the slide. Please try again.');
  }
}