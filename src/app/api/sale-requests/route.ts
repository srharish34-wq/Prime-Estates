import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { audit } from '@/lib/audit';
import { AREA_UNIT_OPTIONS, MAX_IMAGES, MAX_UPLOAD_MB, SUBTYPES, hasBedrooms, type CategoryKey } from '@/lib/constants';
import { encrypt, hashPhone } from '@/lib/crypto';
import { connectDB } from '@/lib/db';
import { maskPhone } from '@/lib/mask';
import { notifyUser } from '@/lib/notify';
import { nextPropertyId } from '@/lib/property-id';
import { clientIp, rateLimit } from '@/lib/rate-limit';
import { PRIVATE_BUCKET, getSupabase } from '@/lib/supabase';
import City from '@/models/City';
import District from '@/models/District';
import OwnerContact from '@/models/OwnerContact';
import Property from '@/models/Property';
import State from '@/models/State';
import User from '@/models/User';

/**
 * Public. The "Sell Your Property" form talks to this one address, two ways:
 *   multipart/form-data  -> uploads ONE photo   { file, draftKey }  ->  { path }
 *   application/json     -> submits the request (saved as PENDING for the CEO)  ->  { ok: true }
 * Errors are answered as { error, fieldErrors? } (fieldErrors keys match the form fields).
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_JSON = 20_000;
const DRAFT_KEY = /^[A-Za-z0-9-]{8,64}$/;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const EN = { locale: 'en', strength: 2 };
const CATEGORY_KEYS = ['RESIDENTIAL', 'COMMERCIAL', 'INDUSTRIAL'];
const AREA_UNITS = AREA_UNIT_OPTIONS.map((u) => u.value);

type Id = { toString(): string };
type Named = { _id: Id; name: string };

/* ---------- small helpers ---------- */
function fail(status: number, error: string, extra: { fieldErrors?: Record<string, string> } = {}, headers: Record<string, string> = {}) {
  return NextResponse.json({ error, ...extra }, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}
const accepted = () => NextResponse.json({ ok: true }, { status: 201, headers: { 'Cache-Control': 'no-store' } });

/** A cross-site POST always carries an Origin header. If it is not this site, refuse. */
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

function normalizePhone(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return d.slice(2);
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  return d;
}

const clean = (v: unknown) => (typeof v === 'string' ? v.replace(CONTROL, '').trim() : '');
const upper = (v: unknown) => (typeof v === 'string' ? v.trim().toUpperCase() : '');
const text = (min: number, max: number, minMsg: string, maxMsg: string) =>
  z.preprocess(clean, z.string().min(min, minMsg).max(max, maxMsg));

const optNumber = (label: string) =>
  z.preprocess(
    (v) => (v === null || v === undefined || v === '' ? null : typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN),
    z.number({ invalid_type_error: `Enter a valid ${label}.` }).finite(`Enter a valid ${label}.`).nullable(),
  );

/* ---------- the submission ---------- */
const schema = z
  .object({
    title: text(5, 120, 'Enter a title of at least 5 characters.', 'The title is too long.'),
    category: z.preprocess(upper, z.string().refine((v) => CATEGORY_KEYS.includes(v), 'Please choose a category.')),
    subtype: z.preprocess(upper, z.string()),
    listingType: z.preprocess(upper, z.enum(['SALE', 'RENT']).catch('SALE')),
    priceOnRequest: z.preprocess((v) => v === true, z.boolean()),
    price: optNumber('price'),
    area: optNumber('area'),
    areaUnit: z.preprocess(upper, z.string().refine((v) => AREA_UNITS.includes(v), 'Choose a valid unit.')),
    bedrooms: optNumber('number of bedrooms'),
    description: text(20, 2000, 'Please write at least 20 characters.', 'The description is too long (maximum 2000 characters).'),
    features: z.preprocess((v) => {
      if (!Array.isArray(v)) return [];
      const seen = new Set<string>();
      const out: string[] = [];
      for (const x of v) {
        if (typeof x !== 'string') continue;
        const f = x.replace(CONTROL, '').trim().slice(0, 40);
        if (f && !seen.has(f.toLowerCase())) {
          seen.add(f.toLowerCase());
          out.push(f);
        }
      }
      return out.slice(0, 12);
    }, z.array(z.string())),
    state: text(1, 60, 'Please select a state.', 'The state name is too long.'),
    district: text(1, 60, 'Please select a district.', 'The district name is too long.'),
    city: text(0, 80, '', 'The city name is too long.'),
    address: text(5, 200, 'Enter the street or locality.', 'The address is too long.'),
    landmark: text(0, 100, '', 'The landmark is too long.'),
    images: z.preprocess(
      (v) => (Array.isArray(v) ? v : []),
      z.array(z.object({ path: z.string().max(200) })).max(MAX_IMAGES, `You can add up to ${MAX_IMAGES} photos.`),
    ),
    draftKey: z.string().regex(DRAFT_KEY, 'Please upload the photos again.'),
    ownerName: text(2, 80, 'Please enter your name.', 'The name is too long.'),
    ownerPhone: z.preprocess(
      (v) => (typeof v === 'string' ? normalizePhone(v) : ''),
      z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number.'),
    ),
    ownerEmail: z.preprocess(
      (v) => (typeof v === 'string' ? v.trim().toLowerCase() : ''),
      z.string().max(120, 'The email is too long.').refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v), 'Enter a valid email address.'),
    ),
    consent: z.preprocess((v) => v === true, z.boolean()),
  })
  .superRefine((d, ctx) => {
    const add = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });

    const subs = SUBTYPES[d.category as CategoryKey];
    if (!subs || !subs.some((s) => s.value === d.subtype)) add('subtype', 'Please choose a property type.');

    if (!d.priceOnRequest) {
      if (!(d.price && d.price > 0)) add('price', 'Enter the price, or tick "Price on request".');
      else if (d.price > 1e11) add('price', 'That price is too large.');
    }
    if (!(d.area && d.area > 0)) add('area', 'Enter the area.');
    else if (d.area > 1e9) add('area', 'That area is too large.');

    if (hasBedrooms(d.category, d.subtype) && d.bedrooms !== null) {
      if (!Number.isInteger(d.bedrooms) || d.bedrooms < 0 || d.bedrooms > 50) add('bedrooms', 'Enter a whole number.');
    }

    if (d.images.length < 1) add('images', 'Add at least one photo.');
    else if (DRAFT_KEY.test(d.draftKey)) {
      // Every photo must live in THIS visitor's own upload folder, so nobody can claim someone else's files.
      const rx = new RegExp(`^sale/${d.draftKey}/[0-9a-f-]{36}\\.(?:jpg|png|webp)$`);
      if (d.images.some((i) => !rx.test(i.path))) add('images', 'One of the photos is not valid. Please upload it again.');
      if (new Set(d.images.map((i) => i.path)).size !== d.images.length) add('images', 'The same photo was added twice.');
    }

    if (!d.consent) add('consent', 'Please tick the box so we can contact you and publish the listing.');
  });

/** True only when every photo really exists in the private bucket. Throws if storage cannot be reached. */
async function allPhotosExist(draftKey: string, paths: string[]): Promise<boolean> {
  const { data, error } = await getSupabase().storage.from(PRIVATE_BUCKET).list(`sale/${draftKey}`, { limit: 100 });
  if (error) throw new Error(`Could not list uploads: ${error.message}`);
  const have = new Set((data ?? []).map((f) => `sale/${draftKey}/${f.name}`));
  return paths.every((p) => have.has(p));
}

async function submit(req: NextRequest) {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_JSON) return fail(413, 'The request is too large.');
  const raw = await req.text();
  if (raw.length > MAX_JSON) return fail(413, 'The request is too large.');

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail(400, 'Invalid request.');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return fail(400, 'Invalid request.');

  // Hidden trap field: people never fill it. Bots are told "thanks" and nothing is saved.
  const trap = (body as Record<string, unknown>).website;
  if (typeof trap === 'string' && trap.trim() !== '') return accepted();

  const byIp = await rateLimit(`sale:ip:${clientIp(req)}`, 5, 3600);
  if (!byIp.ok) return fail(429, 'Too many requests. Please wait a while and try again.', {}, { 'Retry-After': String(byIp.retryAfter) });

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? 'form');
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return fail(400, 'Please check the details and try again.', { fieldErrors });
  }
  const d = parsed.data;
  const phone = d.ownerPhone;

  const byPhone = await rateLimit(`sale:phone:${phone}`, 5, 86_400);
  if (!byPhone.ok) {
    return fail(429, 'You have sent several requests already. Our team will contact you soon.', {}, { 'Retry-After': String(byPhone.retryAfter) });
  }

  await connectDB();

  // Use the official spelling from our location list, so website filters always match.
  const state = await State.findOne({ name: d.state }).collation(EN).select('name').lean<Named | null>();
  if (!state) return fail(400, 'Please check the details and try again.', { fieldErrors: { state: 'Please choose a state from the list.' } });
  const district = await District.findOne({ state: state._id, name: d.district }).collation(EN).select('name').lean<Named | null>();
  if (!district) return fail(400, 'Please check the details and try again.', { fieldErrors: { district: 'Please choose a district from the list.' } });
  let city = d.city;
  if (city) {
    const known = await City.findOne({ district: district._id, name: city }).collation(EN).select('name').lean<{ name: string } | null>();
    if (known) city = known.name;
  }

  if (!(await allPhotosExist(d.draftKey, d.images.map((i) => i.path)))) {
    return fail(400, 'Please check the details and try again.', { fieldErrors: { images: 'One of the photos could not be found. Please upload it again.' } });
  }

  // A double click or a retry must not create two requests.
  const phoneHash = hashPhone(phone);
  const recent = await OwnerContact.find({ ownerPhoneHash: phoneHash, createdAt: { $gte: new Date(Date.now() - 10 * 60 * 1000) } })
    .select('property')
    .limit(5)
    .lean<{ property: Id }[]>();
  if (recent.length > 0) {
    const same = await Property.findOne({ _id: { $in: recent.map((r) => r.property) }, source: 'customer', title: d.title }).select('_id').lean();
    if (same) return accepted();
  }

  const hasBeds = hasBedrooms(d.category, d.subtype);
  const propertyId = await nextPropertyId();
  const created = await Property.create({
    propertyId,
    title: d.title,
    category: d.category,
    subtype: d.subtype,
    listingType: d.listingType,
    description: d.description,
    price: d.priceOnRequest ? null : d.price,
    priceOnRequest: d.priceOnRequest,
    area: d.area,
    areaUnit: d.areaUnit,
    bedrooms: hasBeds ? d.bedrooms : null,
    features: d.features,
    state: state.name,
    district: district.name,
    city,
    address: d.address,
    landmark: d.landmark,
    images: d.images.map((img, i) => ({ path: img.path, isCover: i === 0 })),
    status: 'PENDING',
    source: 'customer',
    submittedAt: new Date(),
    ownerPhoneMasked: maskPhone(phone),
    hasOwnerContact: true,
  });

  // The owner's name and phone live in their own record. If it fails, undo the property so nothing is left half-saved.
  try {
    await OwnerContact.create({
      property: created._id,
      ownerName: d.ownerName,
      ownerPhoneEnc: encrypt(phone),
      ownerPhoneHash: phoneHash,
      ownerEmail: d.ownerEmail,
    });
  } catch (err) {
    await Property.deleteOne({ _id: created._id }).catch(() => undefined);
    throw err;
  }

  // The request is saved. Problems below must never turn into an error for the visitor.
  try {
    await audit({ action: 'PROPERTY_SUBMITTED', entityType: 'Property', entityId: propertyId, details: { source: 'customer' } });
  } catch (err) {
    console.error('[api/sale-requests] audit failed:', err);
  }
  try {
    const ceos = await User.find({ role: 'CEO', isActive: { $ne: false } }).select('_id').limit(5).lean<{ _id: Id }[]>();
    await Promise.all(
      ceos.map((c) =>
        notifyUser({
          userId: c._id.toString(),
          type: 'NEW_SALE_REQUEST',
          title: 'New sale request',
          message: `${d.ownerName} sent a property for sale: ${d.title} (${propertyId}).`,
          link: `/ceo/approvals/${propertyId}`,
        }),
      ),
    );
  } catch (err) {
    console.error('[api/sale-requests] could not notify the CEO:', err);
  }

  return accepted();
}

/* ---------- one photo ---------- */
const isFileLike = (v: FormDataEntryValue | null): v is File =>
  typeof v === 'object' && v !== null && typeof (v as Blob).arrayBuffer === 'function';

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...Array.from(b.slice(from, to)));

/** Decides the real type from the file's first bytes. A renamed .exe is rejected. */
async function sniff(file: Blob): Promise<{ ext: 'jpg' | 'png' | 'webp'; type: string } | null> {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    return { ext: 'png', type: 'image/png' };
  }
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return { ext: 'webp', type: 'image/webp' };
  return null;
}

async function uploadPhoto(req: NextRequest) {
  const maxBytes = MAX_UPLOAD_MB * 1024 * 1024;
  if (Number(req.headers.get('content-length') ?? 0) > maxBytes + 100_000) {
    return fail(413, `The photo is larger than ${MAX_UPLOAD_MB} MB.`);
  }

  const limit = await rateLimit(`sale-upload:${clientIp(req)}`, 40, 3600);
  if (!limit.ok) return fail(429, 'Too many uploads. Please wait a while and try again.', {}, { 'Retry-After': String(limit.retryAfter) });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail(400, 'Invalid upload.');
  }

  const draftKey = String(form.get('draftKey') ?? '');
  if (!DRAFT_KEY.test(draftKey)) return fail(400, 'Invalid upload.');

  const file = form.get('file');
  if (!isFileLike(file)) return fail(400, 'Please choose a photo.');
  if (file.size === 0) return fail(400, 'That photo is empty.');
  if (file.size > maxBytes) return fail(413, `The photo is larger than ${MAX_UPLOAD_MB} MB.`);

  const kind = await sniff(file);
  if (!kind) return fail(400, 'Only JPG, PNG or WebP photos are allowed.');

  const path = `sale/${draftKey}/${randomUUID()}.${kind.ext}`;
  const { error } = await getSupabase()
    .storage.from(PRIVATE_BUCKET)
    .upload(path, Buffer.from(await file.arrayBuffer()), { contentType: kind.type, upsert: false, cacheControl: '3600' });
  if (error) {
    console.error('[api/sale-requests] photo upload failed:', error.message);
    return fail(500, 'The photo could not be saved. Please try again.');
  }

  return NextResponse.json({ path }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
}

/* ---------- entry point ---------- */
export async function POST(req: NextRequest) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');
    const type = (req.headers.get('content-type') ?? '').toLowerCase();
    if (type.includes('multipart/form-data')) return await uploadPhoto(req);
    if (type.includes('application/json')) return await submit(req);
    return fail(415, 'Unsupported request.');
  } catch (err) {
    console.error('[api/sale-requests] failed:', err);
    return fail(500, 'Something went wrong. Please try again.');
  }
}