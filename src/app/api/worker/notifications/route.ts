import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { connectDB } from '@/lib/db';
import { rateLimit } from '@/lib/rate-limit';
import { requireApiRole, type ApiUser } from '@/lib/rbac';
import { countUnreadNotifications, listNotifications } from '@/lib/worker-queries';
import Notification from '@/models/Notification';

/**
 * Worker only, and only the worker's OWN notifications.
 *   GET  -> { items, unread }      (latest 50)
 *   POST -> { action: 'markAllRead' }  or  { action: 'markRead', id }   ->  { ok: true, unread }
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY = 1_000;

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('markAllRead') }),
  z.object({ action: z.literal('markRead'), id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid notification.') }),
]);

function fail(status: number, error: string, headers: Record<string, string> = {}) {
  return NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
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

async function worker(): Promise<ApiUser | NextResponse> {
  const user = await requireApiRole('WORKER');
  if (!user) return fail(401, 'Please log in again.');
  if (user.mustChangePassword) return fail(403, 'PASSWORD_CHANGE_REQUIRED');
  return user;
}

/* ---------- GET ---------- */
export async function GET() {
  try {
    const user = await worker();
    if (user instanceof NextResponse) return user;

    const limit = await rateLimit(`worker-notes:${user.id}`, 240, 60);
    if (!limit.ok) return fail(429, 'Too many requests. Please wait a moment.', { 'Retry-After': String(limit.retryAfter) });

    await connectDB();
    const [items, unread] = await Promise.all([listNotifications(user.id), countUnreadNotifications(user.id)]);
    return NextResponse.json({ items, unread }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/worker/notifications] GET failed:', err);
    return fail(500, 'Could not load notifications. Please try again.');
  }
}

/* ---------- POST ---------- */
export async function POST(req: NextRequest) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');
    const user = await worker();
    if (user instanceof NextResponse) return user;

    if (!(req.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) return fail(415, 'Unsupported request.');
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return fail(413, 'The request is too large.');
    const raw = await req.text();
    if (raw.length > MAX_BODY) return fail(413, 'The request is too large.');

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return fail(400, 'Invalid request.');
    }

    const limit = await rateLimit(`worker-notes-write:${user.id}`, 120, 60);
    if (!limit.ok) return fail(429, 'Too many requests. Please wait a moment.', { 'Retry-After': String(limit.retryAfter) });

    const parsed = schema.safeParse(body);
    if (!parsed.success) return fail(400, 'Invalid request.');

    await connectDB();
    // The user id is always part of the filter, so nobody can touch another person's notifications.
    if (parsed.data.action === 'markAllRead') {
      await Notification.updateMany({ userId: user.id, isRead: { $ne: true } }, { $set: { isRead: true } });
    } else {
      await Notification.updateOne({ _id: parsed.data.id, userId: user.id }, { $set: { isRead: true } });
    }

    const unread = await countUnreadNotifications(user.id);
    return NextResponse.json({ ok: true, unread }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/worker/notifications] POST failed:', err);
    return fail(500, 'Could not update notifications. Please try again.');
  }
}