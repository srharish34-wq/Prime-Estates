import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { connectDB } from '@/lib/db';
import { notifyUser } from '@/lib/notify';
import { clientIp, rateLimit } from '@/lib/rate-limit';
import { getReviewsPage } from '@/lib/public-queries';
import Review from '@/models/Review';
import User from '@/models/User';

/**
 * Public.
 *   GET  -> approved reviews and the star summary: { reviews, summary }
 *   POST -> a visitor's review, saved as NOT approved until the CEO publishes it.
 *           Receives { name, location, rating, text, note, website }  ->  { ok: true } or { error, fieldErrors? }
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY = 5_000;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const NOTES = ['Bought a property', 'Sold a property', 'Joint venture', 'Other service'];
// Reviews are a favourite place for spam adverts, so links are not accepted.
const HAS_LINK = /https?:\/\/|www\./i;

type Id = { toString(): string };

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

const clean = (v: unknown) => (typeof v === 'string' ? v.replace(CONTROL, '').trim() : '');
const text = (min: number, max: number, minMsg: string, maxMsg: string) =>
  z.preprocess(clean, z.string().min(min, minMsg).max(max, maxMsg));

const schema = z.object({
  name: text(2, 60, 'Please enter your name.', 'The name is too long.').refine((v) => !HAS_LINK.test(v), 'Please do not put a web link in the name.'),
  location: text(0, 60, '', 'The city name is too long.').refine((v) => !HAS_LINK.test(v), 'Please do not put a web link here.'),
  rating: z.preprocess(
    (v) => (typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN),
    z.number({ invalid_type_error: 'Please choose a star rating.' }).int('Please choose a star rating.').min(1, 'Please choose a star rating.').max(5, 'Please choose a star rating.'),
  ),
  text: text(20, 600, 'Please write at least 20 characters.', 'The review is too long (maximum 600 characters).').refine(
    (v) => !HAS_LINK.test(v),
    'Please do not include web links in your review.',
  ),
  note: z.preprocess((v) => (typeof v === 'string' && NOTES.includes(v.trim()) ? v.trim() : ''), z.string()),
});

/* ---------- GET: what the website shows ---------- */
export async function GET(req: NextRequest) {
  try {
    const limit = await rateLimit(`reviews:get:${clientIp(req)}`, 120, 60);
    if (!limit.ok) return fail(429, 'Too many requests. Please wait a moment and try again.', {}, { 'Retry-After': String(limit.retryAfter) });

    // Only approved reviews are returned. getReviewsPage never reads anything else.
    const data = await getReviewsPage();
    return NextResponse.json(data, { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=900' } });
  } catch (err) {
    console.error('[api/reviews] GET failed:', err);
    return fail(500, 'Could not load reviews. Please try again.');
  }
}

/* ---------- POST: a new review ---------- */
export async function POST(req: NextRequest) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');
    if (!(req.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) return fail(415, 'Unsupported request.');
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return fail(413, 'The review is too large.');

    const raw = await req.text();
    if (raw.length > MAX_BODY) return fail(413, 'The review is too large.');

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

    const byIp = await rateLimit(`review:ip:${clientIp(req)}`, 3, 3600);
    if (!byIp.ok) return fail(429, 'Thank you. You have already sent several reviews. Please try again later.', {}, { 'Retry-After': String(byIp.retryAfter) });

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

    await connectDB();

    // A double click must not create two reviews.
    const duplicate = await Review.findOne({ name: d.name, text: d.text, createdAt: { $gte: new Date(Date.now() - 60 * 60 * 1000) } })
      .select('_id')
      .lean();
    if (duplicate) return accepted();

    await Review.create({
      name: d.name,
      location: d.location,
      rating: d.rating,
      text: d.text,
      note: d.note,
      isApproved: false, // nothing is public until the CEO publishes it
      isHidden: false,
      source: 'visitor',
    });

    try {
      const ceos = await User.find({ role: 'CEO', isActive: { $ne: false } }).select('_id').limit(5).lean<{ _id: Id }[]>();
      await Promise.all(
        ceos.map((c) =>
          notifyUser({
            userId: c._id.toString(),
            type: 'NEW_REVIEW',
            title: 'New review waiting',
            message: `${d.name} gave ${d.rating} ${d.rating === 1 ? 'star' : 'stars'}. It is waiting for your approval.`,
            link: '/ceo/reviews-content',
          }),
        ),
      );
    } catch (err) {
      console.error('[api/reviews] could not notify the CEO:', err);
    }

    return accepted();
  } catch (err) {
    console.error('[api/reviews] POST failed:', err);
    return fail(500, 'Something went wrong. Please try again.');
  }
}