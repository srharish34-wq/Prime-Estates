import { z } from 'zod';
import {
  AREA_UNIT_VALUES, CATEGORY_KEYS, MAX_FEATURES, MAX_IMAGES, PROPERTY_ID_REGEX, SUBTYPES, hasBedrooms, type CategoryKey,
} from '@/lib/constants';

/**
 * Rules for property records, plus the small helpers every validator file shares.
 * Only plain checks live here (no database), so the same schemas can run on the server and in the browser.
 * Every schema CLEANS what it receives (trims, strips invisible characters, tidies phone numbers),
 * so use the parsed result, never the raw request.
 */

/* ================== shared helpers (the other validator files use these) ================== */

// Invisible control characters. Tabs and new lines (\t \n \r) are allowed through in long text.
export const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
export const OBJECT_ID = /^[a-f\d]{24}$/i;
export const DRAFT_KEY = /^[A-Za-z0-9-]{8,64}$/;
export const MOBILE = /^[6-9]\d{9}$/;
export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const clean = (v: unknown) => (typeof v === 'string' ? v.replace(CONTROL, '').trim() : '');
export const upper = (v: unknown) => (typeof v === 'string' ? v.trim().toUpperCase() : '');
/** Checkbox and form values: true, "true", "on", "1" and 1 all mean yes. */
export const truthy = (v: unknown) => v === true || v === 'true' || v === 'on' || v === '1' || v === 1;

/** "+91 98765 43210", "09876543210" and "9876543210" all become 9876543210. */
export function normalizePhone(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return d.slice(2);
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  return d;
}

/** A cleaned piece of text with its own messages. min 0 allows an empty value. */
export const text = (min: number, max: number, minMsg: string, maxMsg: string) =>
  z.preprocess(clean, z.string().min(min, minMsg).max(max, maxMsg));

/** An optional number: empty becomes null, anything that is not a number is an error. */
export const optNumber = (label: string) =>
  z.preprocess(
    (v) => (v === null || v === undefined || v === '' ? null : typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN),
    z.number({ invalid_type_error: `Enter a valid ${label}.` }).finite(`Enter a valid ${label}.`).nullable(),
  );

export const phoneField = z.preprocess(
  (v) => (typeof v === 'string' ? normalizePhone(v) : ''),
  z.string().regex(MOBILE, 'Enter a valid 10-digit mobile number.'),
);

/** An email that may be left empty. It is lower-cased. */
export const optionalEmailField = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim().toLowerCase() : ''),
  z.string().max(120, 'The email is too long.').refine((v) => v === '' || EMAIL.test(v), 'Enter a valid email address.'),
);

export const propertyIdField = z.preprocess(upper, z.string().regex(PROPERTY_ID_REGEX, 'That property is not valid.'));

/** { fieldName: "first message for that field" }, in the shape every form in this project understands. */
export function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export type CheckResult<T> = { ok: true; data: T } | { ok: false; fieldErrors: Record<string, string> };

/** Runs a schema and gives back either the cleaned data or the field errors. Never throws. */
export function check<S extends z.ZodTypeAny>(schema: S, data: unknown): CheckResult<z.output<S>> {
  const parsed = schema.safeParse(data);
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, fieldErrors: fieldErrorsOf(parsed.error) };
}

/* ================== pieces shared by the worker form and the customer form ================== */

const featuresField = z.preprocess((v) => {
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
  return out.slice(0, MAX_FEATURES);
}, z.array(z.string()));

const imagesField = z.preprocess(
  (v) =>
    Array.isArray(v)
      ? v
          .filter((x) => typeof x === 'object' && x !== null && typeof (x as { path?: unknown }).path === 'string')
          .map((x) => ({ path: String((x as { path: string }).path) }))
      : [],
  z.array(z.object({ path: z.string().max(200) })).max(MAX_IMAGES, `You can add up to ${MAX_IMAGES} photos.`),
);

const listingTypeField = z.preprocess(upper, z.enum(['SALE', 'RENT']).catch('SALE'));

/* ================== worker: save a draft or submit for approval ================== */

/**
 * A draft needs only a title. A submit needs everything.
 * Photos must sit in THIS worker's own upload folder (<userId>/<draftKey>/<uuid>.jpg|png|webp).
 */
export function workerPropertySchema(userId: string) {
  // userId goes inside a pattern below, so it must be a plain database id.
  if (!OBJECT_ID.test(userId)) throw new Error('workerPropertySchema needs a valid user id.');
  const photoPath = new RegExp(`^${userId}/[A-Za-z0-9-]{8,64}/[0-9a-f-]{36}\\.(?:jpg|png|webp)$`);

  return z
    .object({
      action: z.enum(['draft', 'submit'], { errorMap: () => ({ message: 'Invalid request.' }) }),
      id: z.preprocess(upper, z.string().refine((v) => v === '' || PROPERTY_ID_REGEX.test(v), 'That record is not valid.')),
      title: z.preprocess(clean, z.string().max(120, 'The title is too long.')),
      category: z.preprocess(upper, z.string()),
      subtype: z.preprocess(upper, z.string()),
      listingType: listingTypeField,
      priceOnRequest: z.preprocess((v) => v === true, z.boolean()),
      price: optNumber('price'),
      area: optNumber('area'),
      areaUnit: z.preprocess((v) => upper(v) || 'SQFT', z.string().refine((v) => AREA_UNIT_VALUES.includes(v), 'Choose a valid unit.')),
      bedrooms: optNumber('number of bedrooms'),
      description: z.preprocess(clean, z.string().max(2000, 'The description is too long (maximum 2000 characters).')),
      features: featuresField,
      state: z.preprocess(clean, z.string().max(60, 'The state name is too long.')),
      district: z.preprocess(clean, z.string().max(60, 'The district name is too long.')),
      city: z.preprocess(clean, z.string().max(80, 'The city name is too long.')),
      address: z.preprocess(clean, z.string().max(200, 'The address is too long.')),
      landmark: z.preprocess(clean, z.string().max(100, 'The landmark is too long.')),
      images: imagesField,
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

      // Owner. (Whether a submit has both name and phone is checked after merging with what is already saved.)
      if (d.ownerName && d.ownerName.length < 2) add('ownerName', 'Enter the owner name.');
      if (d.ownerPhone && !MOBILE.test(d.ownerPhone)) add('ownerPhone', 'Enter a valid 10-digit mobile number.');
    });
}

export type WorkerPropertyInput = z.output<ReturnType<typeof workerPropertySchema>>;

/* ================== customer: the "Sell Your Property" form ================== */

export const salePropertySchema = z
  .object({
    title: text(5, 120, 'Enter a title of at least 5 characters.', 'The title is too long.'),
    category: z.preprocess(upper, z.string().refine((v) => CATEGORY_KEYS.includes(v), 'Please choose a category.')),
    subtype: z.preprocess(upper, z.string()),
    listingType: listingTypeField,
    priceOnRequest: z.preprocess((v) => v === true, z.boolean()),
    price: optNumber('price'),
    area: optNumber('area'),
    areaUnit: z.preprocess(upper, z.string().refine((v) => AREA_UNIT_VALUES.includes(v), 'Choose a valid unit.')),
    bedrooms: optNumber('number of bedrooms'),
    description: text(20, 2000, 'Please write at least 20 characters.', 'The description is too long (maximum 2000 characters).'),
    features: featuresField,
    state: text(1, 60, 'Please select a state.', 'The state name is too long.'),
    district: text(1, 60, 'Please select a district.', 'The district name is too long.'),
    city: text(0, 80, '', 'The city name is too long.'),
    address: text(5, 200, 'Enter the street or locality.', 'The address is too long.'),
    landmark: text(0, 100, '', 'The landmark is too long.'),
    images: imagesField,
    draftKey: z.string().regex(DRAFT_KEY, 'Please upload the photos again.'),
    ownerName: text(2, 80, 'Please enter your name.', 'The name is too long.'),
    ownerPhone: phoneField,
    ownerEmail: optionalEmailField,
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

export type SalePropertyInput = z.output<typeof salePropertySchema>;

/* ================== CEO: edit the public wording of a listing ================== */

export const ceoPropertyEditSchema = z
  .object({
    title: text(5, 120, 'The title must be at least 5 characters.', 'The title is too long.'),
    description: text(20, 2000, 'The description must be at least 20 characters.', 'The description is too long.'),
    priceOnRequest: z.preprocess((v) => v === true, z.boolean()),
    price: z.preprocess(
      (v) => (v === null || v === undefined || v === '' ? null : typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN),
      z
        .number({ invalid_type_error: 'Enter a valid price.' })
        .finite('Enter a valid price.')
        .int('Enter the price in whole rupees.')
        .positive('Enter a valid price.')
        .max(1e11, 'That price is too large.')
        .nullable(),
    ),
  })
  .superRefine((d, ctx) => {
    if (!d.priceOnRequest && d.price === null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['price'], message: 'Enter the price, or choose "Price on request".' });
    }
  });

export type CeoPropertyEditInput = z.output<typeof ceoPropertyEditSchema>;