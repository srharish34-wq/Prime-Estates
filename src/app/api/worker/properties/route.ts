import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { audit } from '@/lib/audit';
import { AREA_UNIT_OPTIONS, EDITABLE_STATUSES, MAX_IMAGES, SUBTYPES, hasBedrooms, type CategoryKey } from '@/lib/constants';
import { encrypt, hashPhone } from '@/lib/crypto';
import { connectDB } from '@/lib/db';
import { maskPhone } from '@/lib/mask';
import { notifyUser } from '@/lib/notify';
import { nextPropertyId } from '@/lib/property-id';
import { rateLimit } from '@/lib/rate-limit';
import { requireApiRole, type ApiUser } from '@/lib/rbac';
import { PRIVATE_BUCKET, getSupabase } from '@/lib/supabase';
import { listWorkerProperties } from '@/lib/worker-queries';
import City from '@/models/City';
import District from '@/models/District';
import OwnerContact from '@/models/OwnerContact';
import Property from '@/models/Property';
import State from '@/models/State';
import User from '@/models/User';

/**
 * Worker only.
 *   GET   -> the worker's own submitted properties (never drafts, never owner details)
 *   POST  -> save a draft or submit a property for CEO approval
 *            { action:'draft'|'submit', id?, ...form fields, images:[{path}], ownerName?, ownerPhone? }
 *            answers { propertyId, status, hasOwnerContact, ownerPhoneMasked }
 * Errors are answered as { error, fieldErrors? } (fieldErrors keys match the form fields).
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_JSON = 30_000;
const MAX_DRAFTS = 500;
const PROPERTY_ID = /^PE-\d{4}-\d{5}$/;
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

/** The caller must be an active worker right now (checked in the database, not just the login cookie). */
async function worker(): Promise<ApiUser | NextResponse> {
  const user = await requireApiRole('WORKER');
  if (!user) return fail(401, 'Please log in again.');
  if (user.mustChangePassword) return fail(403, 'PASSWORD_CHANGE_REQUIRED');
  return user;
}

function normalizePhone(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return d.slice(2);
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  return d;
}

const clean = (v: unknown) => (typeof v === 'string' ? v.replace(CONTROL, '').trim() : '');
const upper = (v: unknown) => (typeof v === 'string' ? v.trim().toUpperCase() : '');

const optNumber = (label: string) =>
  z.preprocess(
    (v) => (v === null || v === undefined || v === '' ? null : typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN),
    z.number({ invalid_type_error: `Enter a valid ${label}.` }).finite(`Enter a valid ${label}.`).nullable(),
  );

/* ---------- the form ---------- */
function makeSchema(userId: string) {
  // Every photo must sit in THIS worker's own upload folder. (userId is hex, so it is safe inside a pattern.)
  const photoPath = new RegExp(`^${userId}/[A-Za-z0-9-]{8,64}/[0-9a-f-]{36}\\.(?:jpg|png|webp)$`);

  return z
    .object({
      action: z.enum(['draft', 'submit'], { errorMap: () => ({ message: 'Invalid request.' }) }),
      id: z.preprocess(upper, z.string().refine((v) => v === '' || PROPERTY_ID.test(v), 'That record is not valid.')),
      title: z.preprocess(clean, z.string().max(120, 'The title is too long.')),
      category: z.preprocess(upper, z.string()),
      subtype: z.preprocess(upper, z.string()),
      listingType: z.preprocess(upper, z.enum(['SALE', 'RENT']).catch('SALE')),
      priceOnRequest: z.preprocess((v) => v === true, z.boolean()),
      price: optNumber('price'),
      area: optNumber('area'),
      areaUnit: z.preprocess((v) => upper(v) || 'SQFT', z.string().refine((v) => AREA_UNITS.includes(v), 'Choose a valid unit.')),
      bedrooms: optNumber('number of bedrooms'),
      description: z.preprocess(clean, z.string().max(2000, 'The description is too long (maximum 2000 characters).')),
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
      state: z.preprocess(clean, z.string().max(60, 'The state name is too long.')),
      district: z.preprocess(clean, z.string().max(60, 'The district name is too long.')),
      city: z.preprocess(clean, z.string().max(80, 'The city name is too long.')),
      address: z.preprocess(clean, z.string().max(200, 'The address is too long.')),
      landmark: z.preprocess(clean, z.string().max(100, 'The landmark is too long.')),
      images: z.preprocess(
        (v) =>
          Array.isArray(v)
            ? v
                .filter((x) => typeof x === 'object' && x !== null && typeof (x as { path?: unknown }).path === 'string')
                .map((x) => ({ path: String((x as { path: string }).path) }))
            : [],
        z.array(z.object({ path: z.string().max(200) })).max(MAX_IMAGES, `You can add up to ${MAX_IMAGES} photos.`),
      ),
      ownerName: z.preprocess(clean, z.string().max(80, 'The name is too long.')),
      ownerPhone: z.preprocess((v) => (typeof v === 'string' ? normalizePhone(v) : ''), z.string()),
    })
    .superRefine((d, ctx) => {
      const add = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
      const submit = d.action === 'submit';

      if (d.title.length < (submit ? 5 : 3)) add('title', submit ? 'Enter a title of at least 5 characters.' : 'Enter a title to save the draft.');

      // Category and type
      const categoryOk = CATEGORY_KEYS.includes(d.category);
      if (d.category && !categoryOk) add('category', 'Please choose a category.');
      if (submit && !d.category) add('category', 'Please choose a category.');
      const subs = categoryOk ? SUBTYPES[d.category as CategoryKey] : [];
      if (d.subtype && !subs.some((s) => s.value === d.subtype)) add('subtype', 'Please choose a property type.');
      else if (submit && categoryOk && !d.subtype) add('subtype', 'Please choose a property type.');

      // Price and area
      if (!d.priceOnRequest) {
        if (d.price !== null && !(d.price > 0 && d.price <= 1e11)) add('price', 'Enter a valid price.');
        else if (submit && d.price === null) add('price', 'Enter the price, or tick "Price on request".');
      }
      if (d.area !== null && !(d.area > 0 && d.area <= 1e9)) add('area', 'Enter a valid area.');
      else if (submit && d.area === null) add('area', 'Enter the area.');

      if (hasBedrooms(d.category, d.subtype) && d.bedrooms !== null) {
        if (!Number.isInteger(d.bedrooms) || d.bedrooms < 0 || d.bedrooms > 50) add('bedrooms', 'Enter a whole number.');
      }

      if (submit && d.description.length < 20) add('description', 'Please write at least 20 characters.');

      // Place
      if (d.district && !d.state) add('state', 'Please select a state first.');
      if (submit) {
        if (!d.state) add('state', 'Please select a state.');
        else if (!d.district) add('district', 'Please select a district.');
        if (d.address.length < 5) add('address', 'Enter the street or locality.');
        if (d.images.length < 1) add('images', 'Add at least one photo.');
      }

      // Photos
      if (d.images.some((i) => !photoPath.test(i.path))) add('images', 'One of the photos is not valid. Please upload it again.');
      else if (new Set(d.images.map((i) => i.path)).size !== d.images.length) add('images', 'The same photo was added twice.');

      // Owner (checked again for completeness after merging with what is already saved)
      if (d.ownerName && d.ownerName.length < 2) add('ownerName', 'Enter the owner name.');
      if (d.ownerPhone && !/^[6-9]\d{9}$/.test(d.ownerPhone)) add('ownerPhone', 'Enter a valid 10-digit mobile number.');
    });
}

/** True only when every photo really exists in the private bucket. Throws if storage cannot be reached. */
async function photosExist(paths: string[]): Promise<boolean> {
  const byFolder = new Map<string, string[]>();
  for (const p of paths) {
    const cut = p.lastIndexOf('/');
    const folder = p.slice(0, cut);
    byFolder.set(folder, [...(byFolder.get(folder) ?? []), p.slice(cut + 1)]);
  }
  const storage = getSupabase().storage.from(PRIVATE_BUCKET);
  for (const [folder, names] of byFolder) {
    const { data, error } = await storage.list(folder, { limit: 100 });
    if (error) throw new Error(`Could not list uploads: ${error.message}`);
    const have = new Set((data ?? []).map((f) => f.name));
    if (names.some((n) => !have.has(n))) return false;
  }
  return true;
}

/** Best effort. A failure here is logged, never shown to the worker. */
async function removePhotos(userId: string, paths: string[]) {
  const mine = paths.filter((p) => p.startsWith(`${userId}/`));
  if (mine.length === 0) return;
  try {
    const { error } = await getSupabase().storage.from(PRIVATE_BUCKET).remove(mine);
    if (error) console.error('[api/worker/properties] could not remove old photos:', error.message);
  } catch (err) {
    console.error('[api/worker/properties] could not remove old photos:', err);
  }
}

/* ---------- GET: my submitted properties ---------- */
export async function GET(req: NextRequest) {
  try {
    const user = await worker();
    if (user instanceof NextResponse) return user;

    const limit = await rateLimit(`worker-list:${user.id}`, 120, 60);
    if (!limit.ok) return fail(429, 'Too many requests. Please wait a moment.', {}, { 'Retry-After': String(limit.retryAfter) });

    const sp = req.nextUrl.searchParams;
    const size = parseInt(sp.get('pageSize') ?? '', 10);
    await connectDB();
    const result = await listWorkerProperties(user.id, {
      status: (sp.get('status') ?? '').toUpperCase() || undefined,
      q: (sp.get('q') ?? '').slice(0, 60),
      page: parseInt(sp.get('page') ?? '', 10) || 1,
      pageSize: Number.isFinite(size) ? Math.min(50, Math.max(1, size)) : 20,
    });
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/worker/properties] GET failed:', err);
    return fail(500, 'Could not load your properties. Please try again.');
  }
}

/* ---------- POST: save a draft or submit ---------- */
interface ExistingRaw {
  _id: Id;
  propertyId: string;
  status: string;
  images?: { path?: string }[];
}

export async function POST(req: NextRequest) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');
    const user = await worker();
    if (user instanceof NextResponse) return user;

    if (!(req.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) return fail(415, 'Unsupported request.');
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

    const limit = await rateLimit(`worker-save:${user.id}`, 600, 3600);
    if (!limit.ok) return fail(429, 'You are saving too fast. Please wait a moment.', {}, { 'Retry-After': String(limit.retryAfter) });

    const parsed = makeSchema(user.id).safeParse(body);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!fieldErrors[key]) fieldErrors[key] = issue.message;
      }
      return fail(400, 'Please check the details and try again.', { fieldErrors });
    }
    const d = parsed.data;
    const submit = d.action === 'submit';

    await connectDB();

    /* Is this a brand new record, or an edit of one of the worker's own? */
    let existing: ExistingRaw | null = null;
    if (d.id) {
      existing = await Property.findOne({ propertyId: d.id, submittedBy: user.id }).select('_id propertyId status images').lean<ExistingRaw | null>();
      if (!existing) return fail(404, 'That property could not be found.');
      if (!EDITABLE_STATUSES.includes(existing.status)) {
        return fail(409, 'This record can no longer be edited. Only drafts and records that need correction can be changed.');
      }
    } else if (!submit) {
      const drafts = await Property.countDocuments({ submittedBy: user.id, status: 'DRAFT' });
      if (drafts >= MAX_DRAFTS) return fail(409, 'You have too many drafts. Please submit or delete some first.');
    }

    /* Owner details: merge with what is already saved, so "leave empty to keep" works. */
    const prevOwner = existing
      ? await OwnerContact.findOne({ property: existing._id }).select('ownerName ownerPhoneEnc').lean<{ ownerName?: string; ownerPhoneEnc?: string } | null>()
      : null;
    const nameAfter = d.ownerName || prevOwner?.ownerName || '';
    const phoneAfter = !!d.ownerPhone || !!prevOwner?.ownerPhoneEnc;
    const ownerComplete = nameAfter.length >= 2 && phoneAfter;
    if (submit && !ownerComplete) {
      const fieldErrors: Record<string, string> = {};
      if (nameAfter.length < 2) fieldErrors.ownerName = 'Enter the owner name.';
      if (!phoneAfter) fieldErrors.ownerPhone = 'Enter a valid 10-digit mobile number.';
      return fail(400, 'Please check the details and try again.', { fieldErrors });
    }

    /* Use the official spelling from our location list, so website filters always match. */
    let stateName = '';
    let districtName = '';
    let cityName = d.city;
    if (d.state) {
      const state = await State.findOne({ name: d.state }).collation(EN).select('name').lean<Named | null>();
      if (!state) return fail(400, 'Please check the details and try again.', { fieldErrors: { state: 'Please choose a state from the list.' } });
      stateName = state.name;
      if (d.district) {
        const district = await District.findOne({ state: state._id, name: d.district }).collation(EN).select('name').lean<Named | null>();
        if (!district) return fail(400, 'Please check the details and try again.', { fieldErrors: { district: 'Please choose a district from the list.' } });
        districtName = district.name;
        if (cityName) {
          const known = await City.findOne({ district: district._id, name: cityName }).collation(EN).select('name').lean<{ name: string } | null>();
          if (known) cityName = known.name;
        }
      }
    }

    /* Every photo must really be in storage. */
    const paths = d.images.map((i) => i.path);
    if (paths.length > 0 && !(await photosExist(paths))) {
      return fail(400, 'Please check the details and try again.', { fieldErrors: { images: 'One of the photos could not be found. Please upload it again.' } });
    }

    const now = new Date();
    const fields = {
      title: d.title,
      category: d.category,
      subtype: d.subtype,
      listingType: d.listingType,
      description: d.description,
      price: d.priceOnRequest ? null : d.price,
      priceOnRequest: d.priceOnRequest,
      area: d.area,
      areaUnit: d.areaUnit,
      bedrooms: hasBedrooms(d.category, d.subtype) ? d.bedrooms : null,
      features: d.features,
      state: stateName,
      district: districtName,
      city: cityName,
      address: d.address,
      landmark: d.landmark,
      images: paths.map((path, i) => ({ path, isCover: i === 0 })),
      hasOwnerContact: ownerComplete,
    };

    let propertyId: string;
    let status: string;
    let hasOwnerContact: boolean;
    let ownerPhoneMasked: string;
    let created = false;

    if (existing) {
      /* ----- edit: owner details first, then the record (guarded by status, so two tabs cannot clash) ----- */
      if (d.ownerName || d.ownerPhone) {
        await OwnerContact.findOneAndUpdate(
          { property: existing._id },
          {
            $set: {
              ...(d.ownerName ? { ownerName: d.ownerName } : {}),
              ...(d.ownerPhone ? { ownerPhoneEnc: encrypt(d.ownerPhone), ownerPhoneHash: hashPhone(d.ownerPhone) } : {}),
            },
          },
          { upsert: true, setDefaultsOnInsert: true },
        );
      }

      const set: Record<string, unknown> = { ...fields, ...(d.ownerPhone ? { ownerPhoneMasked: maskPhone(d.ownerPhone) } : {}) };
      if (submit) Object.assign(set, { status: 'PENDING', submittedAt: now, correctionNote: '', rejectionReason: '' });

      const updated = await Property.findOneAndUpdate(
        { _id: existing._id, submittedBy: user.id, status: { $in: EDITABLE_STATUSES } },
        { $set: set },
        { new: true },
      )
        .select('propertyId status hasOwnerContact ownerPhoneMasked')
        .lean<{ propertyId: string; status: string; hasOwnerContact?: boolean; ownerPhoneMasked?: string } | null>();
      if (!updated) return fail(409, 'This record can no longer be edited.');

      propertyId = updated.propertyId;
      status = updated.status;
      hasOwnerContact = !!updated.hasOwnerContact;
      ownerPhoneMasked = updated.ownerPhoneMasked ?? '';

      // Photos the worker removed are deleted from storage.
      const removed = (existing.images ?? []).map((i) => i.path).filter((p): p is string => !!p && !paths.includes(p));
      await removePhotos(user.id, removed);
    } else {
      /* ----- new record ----- */
      propertyId = await nextPropertyId();
      ownerPhoneMasked = d.ownerPhone ? maskPhone(d.ownerPhone) : '';
      const doc = await Property.create({
        propertyId,
        ...fields,
        status: submit ? 'PENDING' : 'DRAFT',
        source: 'worker',
        submittedBy: user.id,
        ...(submit ? { submittedAt: now } : {}),
        ownerPhoneMasked,
      });

      // Owner details live in their own record. If it fails, undo the property so nothing is left half-saved.
      if (d.ownerName || d.ownerPhone) {
        try {
          await OwnerContact.create({
            property: doc._id,
            ownerName: d.ownerName,
            ownerPhoneEnc: d.ownerPhone ? encrypt(d.ownerPhone) : '',
            ownerPhoneHash: d.ownerPhone ? hashPhone(d.ownerPhone) : '',
            ownerEmail: '',
          });
        } catch (err) {
          await Property.deleteOne({ _id: doc._id }).catch(() => undefined);
          throw err;
        }
      }

      status = submit ? 'PENDING' : 'DRAFT';
      hasOwnerContact = ownerComplete;
      created = true;
    }

    /* The record is saved. Problems below must never turn into an error for the worker. */
    if (submit) {
      try {
        await audit({
          actorId: user.id,
          action: 'PROPERTY_SUBMITTED',
          entityType: 'Property',
          entityId: propertyId,
          details: { source: 'worker', resubmitted: existing?.status === 'NEEDS_CORRECTION' },
        });
      } catch (err) {
        console.error('[api/worker/properties] audit failed:', err);
      }
      try {
        const ceos = await User.find({ role: 'CEO', isActive: { $ne: false } }).select('_id').limit(5).lean<{ _id: Id }[]>();
        await Promise.all(
          ceos.map((c) =>
            notifyUser({
              userId: c._id.toString(),
              type: 'NEW_SUBMISSION',
              title: existing?.status === 'NEEDS_CORRECTION' ? 'Property corrected and resubmitted' : 'New property submitted',
              message: `${user.name} submitted ${d.title} (${propertyId}) for approval.`,
              link: `/ceo/approvals/${propertyId}`,
            }),
          ),
        );
      } catch (err) {
        console.error('[api/worker/properties] could not notify the CEO:', err);
      }
    }

    return NextResponse.json(
      { propertyId, status, hasOwnerContact, ownerPhoneMasked },
      { status: created ? 201 : 200, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    console.error('[api/worker/properties] POST failed:', err);
    return fail(500, 'Something went wrong. Please try again.');
  }
}