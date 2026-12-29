import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { connectDB } from '@/lib/db';
import { notifyUser } from '@/lib/notify';
import { clientIp, rateLimit } from '@/lib/rate-limit';
import Enquiry from '@/models/Enquiry';
import Property from '@/models/Property';
import User from '@/models/User';

/**
 * Public. Used by the Contact page form and by the enquiry form on a property page.
 *
 * Contact page:  { source:'CONTACT', name, phone, email, interest, message, website }
 * Property page: { propertyId, name, phone, email, message, website }
 *
 * Errors are answered as { error, fieldErrors? } (fieldErrors keys match the form fields).
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY = 10_000; // bytes of JSON we are willing to read
const PROPERTY_ID = /^PE-\d{4}-\d{5}$/;
const INTERESTS = ['BUY', 'SELL', 'JOINT_VENTURE', 'OTHER_SERVICE', 'OTHER'] as const;
// Invisible control characters (keeps tabs and new lines out of this list on purpose).
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/* ---------- validation ---------- */
function normalizePhone(raw: string): string {
  const d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return d.slice(2);
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  return d;
}

const text = (min: number, max: number, minMsg: string, maxMsg: string) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v.replace(CONTROL, '').trim() : ''),
    z.string().min(min, minMsg).max(max, maxMsg),
  );

const schema = z.object({
  name: text(2, 80, 'Please enter your name.', 'The name is too long.'),
  phone: z.preprocess(
    (v) => (typeof v === 'string' ? normalizePhone(v) : ''),
    z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number.'),
  ),
  email: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim().toLowerCase() : ''),
    z
      .string()
      .max(120, 'The email is too long.')
      .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v), 'Enter a valid email address.'),
  ),
  interest: z.preprocess((v) => (typeof v === 'string' ? v.toUpperCase() : 'OTHER'), z.enum(INTERESTS).catch('OTHER')),
  message: text(0, 1200, '', 'The message is too long (maximum 1200 characters).'),
  propertyId: z.preprocess((v) => (typeof v === 'string' ? v.trim().toUpperCase() : ''), z.string().max(20)),
});

/* ---------- small helpers ---------- */
function fail(status: number, error: string, extra: { fieldErrors?: Record<string, string> } = {}, headers: Record<string, string> = {}) {
  return NextResponse.json({ error, ...extra }, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}
const accepted = () => NextResponse.json({ ok: true }, { status: 201, headers: { 'Cache-Control': 'no-store' } });

/** Browsers always send Origin on a cross-site POST. If it is not this site, refuse. */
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

/* ---------- POST ---------- */
export async function POST(req: NextRequest) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');
    if (!(req.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) {
      return fail(415, 'Unsupported request.');
    }
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return fail(413, 'The message is too large.');

    const raw = await req.text();
    if (raw.length > MAX_BODY) return fail(413, 'The message is too large.');

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return fail(400, 'Invalid request.');
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return fail(400, 'Invalid request.');

    // Hidden trap field. A person never fills it. Bots are told "thanks" and nothing is saved.
    const trap = (body as Record<string, unknown>).website;
    if (typeof trap === 'string' && trap.trim() !== '') return accepted();

    const byIp = await rateLimit(`enquiry:ip:${clientIp(req)}`, 10, 600);
    if (!byIp.ok) {
      return fail(429, 'Too many requests. Please wait a few minutes and try again.', {}, { 'Retry-After': String(byIp.retryAfter) });
    }

    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!fieldErrors[key]) fieldErrors[key] = issue.message;
      }
      return fail(400, 'Please check the details and try again.', { fieldErrors });
    }

    const { name, phone, email, interest, propertyId } = parsed.data;
    let { message } = parsed.data;

    if (propertyId && !PROPERTY_ID.test(propertyId)) return fail(400, 'That property link is not valid.');
    if (!propertyId && message.length < 5) {
      return fail(400, 'Please check the details and try again.', { fieldErrors: { message: 'Please write a short message.' } });
    }

    // The same number cannot flood the CEO from many devices.
    const byPhone = await rateLimit(`enquiry:phone:${phone}`, 6, 3600);
    if (!byPhone.ok) {
      return fail(429, 'You have sent several messages already. Our team will contact you soon.', {}, { 'Retry-After': String(byPhone.retryAfter) });
    }

    await connectDB();

    // For a property enquiry, trust only the database (never the title the browser sent).
    let propertyTitle = '';
    if (propertyId) {
      const p = await Property.findOne({ propertyId, status: 'APPROVED', isActive: true })
        .select('title isSold')
        .lean<{ title: string; isSold?: boolean } | null>();
      if (!p) return fail(404, 'This property is no longer available.');
      if (p.isSold) return fail(409, 'This property has been sold out and no longer accepts enquiries.');
      propertyTitle = p.title;
      if (!message) message = `I am interested in ${p.title} (${propertyId}).`;
    }

    // A double click or a retry must not create two enquiries.
    const duplicate = await Enquiry.findOne({
      phone,
      message,
      propertyId: propertyId || { $in: [null, ''] },
      createdAt: { $gte: new Date(Date.now() - 10 * 60 * 1000) },
    })
      .select('_id')
      .lean();
    if (duplicate) return accepted();

    await Enquiry.create({
      source: propertyId ? 'PROPERTY' : 'CONTACT',
      name,
      phone,
      email,
      interest: propertyId ? 'BUY' : interest,
      message,
      propertyId,
      propertyTitle,
      status: 'NEW',
    });

    // The enquiry is saved. A problem while alerting the CEO must never turn into an error for the visitor.
    try {
      const ceos = await User.find({ role: 'CEO', isActive: { $ne: false } })
        .select('_id')
        .limit(5)
        .lean<{ _id: { toString(): string } }[]>();
      await Promise.all(
        ceos.map((c) =>
          notifyUser({
            userId: c._id.toString(),
            type: 'NEW_ENQUIRY',
            title: propertyId ? 'New property enquiry' : 'New contact message',
            message: `${name} (${phone})${propertyId ? ` asked about ${propertyId}` : ''}: ${message.slice(0, 120)}`,
            link: '/ceo/leads',
          }),
        ),
      );
    } catch (err) {
      console.error('[api/enquiries] could not notify the CEO:', err);
    }

    return accepted();
  } catch (err) {
    console.error('[api/enquiries] failed:', err);
    return fail(500, 'Something went wrong. Please try again.');
  }
}