import bcrypt from 'bcryptjs';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { audit } from '@/lib/audit';
import { connectDB } from '@/lib/db';
import { rateLimit } from '@/lib/rate-limit';
import { requireApiRole } from '@/lib/rbac';
import User from '@/models/User';

/**
 * Worker only. Changes the worker's own password.
 *   POST { currentPassword, newPassword }  ->  { ok: true }
 * Errors are answered as { error, fieldErrors? }. The keys are "current" and "next", which are the
 * field names the Change Password form (ChangePasswordForm.tsx) shows messages under.
 *
 * Unlike the other worker routes, this one ALSO works while the worker still has the temporary password
 * (mustChangePassword is true). That is the whole point: a new worker must be able to set a real password.
 * After success the form signs the worker out, so the next login picks up the new account state.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY = 1_000;
const MAX_PASSWORD = 72; // bcrypt ignores everything after 72 characters
const ATTEMPTS = 8; // wrong "current password" guesses allowed ...
const WINDOW_SEC = 15 * 60; // ... in this many seconds

function fail(status: number, error: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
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

// Passwords are never trimmed or cleaned: spaces and symbols are allowed exactly as typed.
const schema = z.object({
  currentPassword: z.string({ required_error: 'Enter your current password.', invalid_type_error: 'Enter your current password.' }).min(1, 'Enter your current password.').max(MAX_PASSWORD, 'Your current password is not correct.'),
  newPassword: z
    .string({ required_error: 'Enter a new password.', invalid_type_error: 'Enter a new password.' })
    .min(8, 'The new password must have at least 8 characters.')
    .max(MAX_PASSWORD, `The new password can have at most ${MAX_PASSWORD} characters.`)
    .regex(/[A-Za-z]/, 'The new password needs at least one letter.')
    .regex(/\d/, 'The new password needs at least one number.'),
});

export async function POST(req: NextRequest) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');

    // Allowed for any active worker, including one who still has a temporary password.
    const user = await requireApiRole('WORKER');
    if (!user) return fail(401, 'Please log in again.');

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
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return fail(400, 'Invalid request.');

    // Someone who has found a logged-in phone must not be able to guess the current password.
    const limit = await rateLimit(`worker-password:${user.id}`, ATTEMPTS, WINDOW_SEC);
    if (!limit.ok) {
      return fail(429, 'Too many attempts. Please wait a few minutes and try again.', {}, { 'Retry-After': String(limit.retryAfter) });
    }

    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      const names: Record<string, string> = { currentPassword: 'current', newPassword: 'next' };
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = names[String(issue.path[0])] ?? 'form';
        if (!fieldErrors[key]) fieldErrors[key] = issue.message;
      }
      return fail(400, 'Please check the details and try again.', { fieldErrors });
    }
    const { currentPassword, newPassword } = parsed.data;

    await connectDB();
    // passwordHash is hidden from normal queries, so it must be asked for by name.
    const record = await User.findById(user.id).select('+passwordHash').lean<{ passwordHash?: string } | null>();
    const matches = !!record?.passwordHash && (await bcrypt.compare(currentPassword, record.passwordHash));
    if (!matches) {
      return fail(400, 'Your current password is not correct.', { fieldErrors: { current: 'Your current password is not correct.' } });
    }

    if (newPassword === currentPassword) {
      return fail(400, 'The new password must be different from the current one.', {
        fieldErrors: { next: 'The new password must be different from the current one.' },
      });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    // Only change an account that is still an active worker (it could have been switched off a moment ago).
    const changed = await User.updateOne(
      { _id: user.id, role: 'WORKER', isActive: { $ne: false } },
      { $set: { passwordHash, mustChangePassword: false } },
    );
    if (!changed.matchedCount) return fail(401, 'Please log in again.');

    // The password is already changed. A logging problem must not turn into an error for the worker.
    // (The audit log never keeps a password: lib/audit.ts hides anything that looks like one.)
    try {
      await audit({ actorId: user.id, action: 'WORKER_PASSWORD_CHANGED', entityType: 'User', entityId: user.id });
    } catch (err) {
      console.error('[api/worker/profile] audit failed:', err);
    }

    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/worker/profile] failed:', err);
    return fail(500, 'Could not change the password. Please try again.');
  }
}