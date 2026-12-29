import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { MAX_UPLOAD_MB } from '@/lib/constants';
import { rateLimit } from '@/lib/rate-limit';
import { requireApiRole, type ApiUser } from '@/lib/rbac';
import { PRIVATE_BUCKET, getSupabase } from '@/lib/supabase';

/**
 * Worker only. Receives ONE photo as multipart/form-data { file, draftKey } and answers { path }.
 *
 * The folder is named "upload-url", but the photo travels through the server on purpose:
 * that way the server can check the REAL file type, and the browser never needs a storage key.
 * Photos are saved in the PRIVATE bucket as <workerId>/<draftKey>/<uuid>.<ext>.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const DRAFT_KEY = /^[A-Za-z0-9-]{8,64}$/;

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

export async function POST(req: NextRequest) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');
    const user = await worker();
    if (user instanceof NextResponse) return user;

    if (!(req.headers.get('content-type') ?? '').toLowerCase().includes('multipart/form-data')) return fail(415, 'Unsupported request.');

    const maxBytes = MAX_UPLOAD_MB * 1024 * 1024;
    if (Number(req.headers.get('content-length') ?? 0) > maxBytes + 100_000) return fail(413, `The photo is larger than ${MAX_UPLOAD_MB} MB.`);

    // 100 properties a day with several photos each is normal work, so the limit is generous.
    const limit = await rateLimit(`worker-upload:${user.id}`, 1500, 3600);
    if (!limit.ok) return fail(429, 'Too many uploads. Please wait a moment and try again.', { 'Retry-After': String(limit.retryAfter) });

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

    // The folder starts with the worker's own id. The save route refuses any photo outside it.
    const path = `${user.id}/${draftKey}/${randomUUID()}.${kind.ext}`;
    const { error } = await getSupabase()
      .storage.from(PRIVATE_BUCKET)
      .upload(path, Buffer.from(await file.arrayBuffer()), { contentType: kind.type, upsert: false, cacheControl: '3600' });
    if (error) {
      console.error('[api/worker/upload-url] upload failed:', error.message);
      return fail(500, 'The photo could not be saved. Please try again.');
    }

    return NextResponse.json({ path }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/worker/upload-url] failed:', err);
    return fail(500, 'The photo could not be saved. Please try again.');
  }
}