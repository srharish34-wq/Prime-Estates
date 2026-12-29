import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { connectDB } from '@/lib/db';
import { notifyUser } from '@/lib/notify';
import { clientIp, rateLimit } from '@/lib/rate-limit';
import District from '@/models/District';
import JvLead from '@/models/JvLead';
import State from '@/models/State';
import User from '@/models/User';

/**
 * Public. Used by the Joint Venture page form.
 * Receives { name, company, phone, email, state, district, city, landSize, landSizeUnit, proposalType, message, website }
 * Answers { ok: true } or { error, fieldErrors? }.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY = 10_000;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const EN = { locale: 'en', strength: 2 };
const PROPOSALS = ['LANDOWNER', 'DEVELOPER', 'COMMERCIAL_INDUSTRIAL', 'OTHER'] as const;
const UNITS = ['ACRE', 'CENT', 'GROUND', 'SQFT'] as const;

type Id = { toString(): string };
type Named = { _id: Id; name: string };

function fail(status: number, error: string, extra: { fieldErrors?: Record<string, string> } = {}, headers: Record<string, string> = {}) {
  return NextResponse.json({ error, ...extra }, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}
const accepted = () => NextResponse.json({ ok: true }, { status: 201, headers: { 'Cache-Control': 'no-store' } });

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

const schema = z.object({
  name: text(2, 80, 'Please enter your name.', 'The name is too long.'),
  company: text(0, 100, '', 'The company name is too long.'),
  phone: z.preprocess(
    (v) => (typeof v === 'string' ? normalizePhone(v) : ''),
    z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number.'),
  ),
  email: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim().toLowerCase() : ''),
    z.string().max(120, 'The email is too long.').refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v), 'Enter a valid email address.'),
  ),
  state: text(1, 60, 'Please select a state.', 'The state name is too long.'),
  district: text(1, 60, 'Please select a district.', 'The district name is too long.'),
  city: text(0, 80, '', 'The city name is too long.'),
  landSize: z.preprocess(
    (v) => (v === null || v === undefined || v === '' ? null : typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN),
    z
      .number({ invalid_type_error: 'Enter a number greater than zero.' })
      .finite('Enter a number greater than zero.')
      .gt(0, 'Enter a number greater than zero.')
      .max(10_000_000, 'That number is too large.')
      .nullable(),
  ),
  landSizeUnit: z.preprocess(upper, z.enum(UNITS).catch('ACRE')),
  proposalType: z.preprocess(upper, z.enum(PROPOSALS).catch('OTHER')),
  message: text(10, 1500, 'Please tell us a little about your proposal (at least 10 characters).', 'The proposal is too long (maximum 1500 characters).'),
});

export async function POST(req: NextRequest) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');
    if (!(req.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) return fail(415, 'Unsupported request.');
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return fail(413, 'The proposal is too large.');

    const raw = await req.text();
    if (raw.length > MAX_BODY) return fail(413, 'The proposal is too large.');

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

    const byIp = await rateLimit(`jv:ip:${clientIp(req)}`, 6, 600);
    if (!byIp.ok) return fail(429, 'Too many requests. Please wait a few minutes and try again.', {}, { 'Retry-After': String(byIp.retryAfter) });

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

    const byPhone = await rateLimit(`jv:phone:${d.phone}`, 3, 86_400);
    if (!byPhone.ok) {
      return fail(429, 'You have already sent a proposal. Our team will contact you soon.', {}, { 'Retry-After': String(byPhone.retryAfter) });
    }

    await connectDB();

    // Store the official spelling from our location list.
    const state = await State.findOne({ name: d.state }).collation(EN).select('name').lean<Named | null>();
    if (!state) return fail(400, 'Please check the details and try again.', { fieldErrors: { state: 'Please choose a state from the list.' } });
    const district = await District.findOne({ state: state._id, name: d.district }).collation(EN).select('name').lean<Named | null>();
    if (!district) return fail(400, 'Please check the details and try again.', { fieldErrors: { district: 'Please choose a district from the list.' } });

    // A double click or a retry must not create two leads.
    const duplicate = await JvLead.findOne({ phone: d.phone, message: d.message, createdAt: { $gte: new Date(Date.now() - 10 * 60 * 1000) } })
      .select('_id')
      .lean();
    if (duplicate) return accepted();

    await JvLead.create({
      name: d.name,
      company: d.company,
      phone: d.phone,
      email: d.email,
      state: state.name,
      district: district.name,
      city: d.city,
      landSize: d.landSize,
      landSizeUnit: d.landSizeUnit,
      proposalType: d.proposalType,
      message: d.message,
      status: 'NEW',
    });

    // The lead is saved. A problem while alerting the CEO must never turn into an error for the visitor.
    try {
      const ceos = await User.find({ role: 'CEO', isActive: { $ne: false } }).select('_id').limit(5).lean<{ _id: Id }[]>();
      await Promise.all(
        ceos.map((c) =>
          notifyUser({
            userId: c._id.toString(),
            type: 'NEW_JV_LEAD',
            title: 'New joint venture proposal',
            message: `${d.name} (${d.phone}) from ${district.name}, ${state.name}: ${d.message.slice(0, 120)}`,
            link: '/ceo/leads?tab=jv',
          }),
        ),
      );
    } catch (err) {
      console.error('[api/jv-leads] could not notify the CEO:', err);
    }

    return accepted();
  } catch (err) {
    console.error('[api/jv-leads] failed:', err);
    return fail(500, 'Something went wrong. Please try again.');
  }
}