import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { audit } from '@/lib/audit';
import { connectDB } from '@/lib/db';
import { notifyUser } from '@/lib/notify';
import { rateLimit } from '@/lib/rate-limit';
import { requireApiRole, type ApiUser } from '@/lib/rbac';
import { PRIVATE_BUCKET, PUBLIC_BUCKET, getSupabase } from '@/lib/supabase';
import Property from '@/models/Property';

/**
 * CEO only. One decision on a PENDING property. [id] is the Property ID, for example PE-2026-00124.
 *   POST { decision: 'approve' | 'reject' | 'changes', note }
 *     approve  -> photos are copied to the public bucket, then the property goes live
 *     reject   -> note (reason) is required, the worker reads it
 *     changes  -> note is required, the property goes back to the worker as NEEDS_CORRECTION
 *   Answers { ok, propertyId, status }.
 *
 * Only ONE decision can win. If someone else decided first, the answer is 409.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Approving copies every photo to the public bucket, which can take a while.
export const maxDuration = 60;

const MAX_BODY = 3_000;
const PROPERTY_ID = /^PE-\d{4}-\d{5}$/;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const CONTENT_TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

type Id = { toString(): string };
interface RawImage {
  path?: string;
  publicUrl?: string;
  isCover?: boolean;
}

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

const schema = z
  .object({
    decision: z.enum(['approve', 'reject', 'changes'], { errorMap: () => ({ message: 'Choose approve, reject or changes.' }) }),
    note: z.preprocess((v) => (typeof v === 'string' ? v.replace(CONTROL, '').trim() : ''), z.string().max(500, 'The note is too long. Please keep it under 500 characters.')),
  })
  .superRefine((d, ctx) => {
    if (d.decision !== 'approve' && d.note.length < 5) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['note'], message: 'Please write a note of at least 5 characters. The worker will read it.' });
    }
  });

/** Best effort. Never throws. */
async function removePublicCopies(targets: string[]) {
  if (targets.length === 0) return;
  try {
    const { error } = await getSupabase().storage.from(PUBLIC_BUCKET).remove(targets);
    if (error) console.error('[review] could not clean up public copies:', error.message);
  } catch (err) {
    console.error('[review] could not clean up public copies:', err);
  }
}

/** Copies photos from the private bucket to the public one. If any photo fails, the copies made so far are removed and it throws. */
async function publishImages(propertyId: string, images: RawImage[]): Promise<{ images: RawImage[]; targets: string[] }> {
  const sb = getSupabase();
  const valid = images.filter((i): i is RawImage & { path: string } => !!i.path);
  const out: RawImage[] = [];
  const targets: string[] = [];

  try {
    for (let start = 0; start < valid.length; start += 4) {
      const batch = valid.slice(start, start + 4);
      const done = await Promise.all(
        batch.map(async (img, k) => {
          const index = start + k + 1;
          const file = img.path.split('/').pop() ?? `photo-${index}.jpg`;
          const ext = (file.split('.').pop() ?? 'jpg').toLowerCase();
          const target = `properties/${propertyId}/${index}-${file}`;

          const { data, error } = await sb.storage.from(PRIVATE_BUCKET).download(img.path);
          if (error || !data) throw new Error(`Could not read ${img.path}: ${error?.message ?? 'no data'}`);

          const up = await sb.storage.from(PUBLIC_BUCKET).upload(target, data, {
            contentType: CONTENT_TYPES[ext] ?? (data.type || 'image/jpeg'),
            upsert: true,
            cacheControl: '31536000',
          });
          if (up.error) throw new Error(`Could not publish ${target}: ${up.error.message}`);
          targets.push(target);

          const publicUrl = sb.storage.from(PUBLIC_BUCKET).getPublicUrl(target).data.publicUrl;
          return { path: img.path, isCover: !!img.isCover, publicUrl };
        }),
      );
      out.push(...done);
    }
  } catch (err) {
    await removePublicCopies(targets);
    throw err;
  }
  return { images: out, targets };
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    if (!sameSite(req)) return fail(403, 'This request was not allowed.');
    const ceo = await ceoOnly();
    if (ceo instanceof NextResponse) return ceo;

    const propertyId = String(params.id ?? '').trim().toUpperCase();
    if (!PROPERTY_ID.test(propertyId)) return fail(404, 'Property not found.');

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

    const limit = await rateLimit(`ceo-review:${ceo.id}`, 300, 3600);
    if (!limit.ok) return fail(429, 'Too many decisions. Please wait a while.', {}, { 'Retry-After': String(limit.retryAfter) });

    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!fieldErrors[key]) fieldErrors[key] = issue.message;
      }
      return fail(400, 'Please check the details and try again.', { fieldErrors });
    }
    const { decision, note } = parsed.data;

    await connectDB();
    const p = await Property.findOne({ propertyId })
      .select('propertyId status images submittedBy title')
      .lean<{ propertyId: string; status: string; images?: RawImage[]; submittedBy?: Id | null; title: string } | null>();
    // Drafts are private to the worker, so they are answered like a missing record.
    if (!p || p.status === 'DRAFT') return fail(404, 'Property not found.');
    if (p.status !== 'PENDING') return fail(409, 'This property was already reviewed.', { status: p.status });

    const now = new Date();
    let set: Record<string, unknown>;
    let newStatus: string;
    let publicTargets: string[] = [];

    if (decision === 'approve') {
      let published: { images: RawImage[]; targets: string[] };
      try {
        published = await publishImages(propertyId, p.images ?? []);
      } catch (err) {
        console.error('[review] photo publishing failed:', err);
        // Nothing has been changed yet, so it is safe to try again.
        return fail(502, 'The photos could not be published, so nothing was changed. Please try again.');
      }
      publicTargets = published.targets;
      newStatus = 'APPROVED';
      set = { status: 'APPROVED', isActive: true, images: published.images, rejectionReason: '', correctionNote: '', reviewedBy: ceo.id, reviewedAt: now };
    } else if (decision === 'reject') {
      newStatus = 'REJECTED';
      set = { status: 'REJECTED', rejectionReason: note, correctionNote: '', reviewedBy: ceo.id, reviewedAt: now };
    } else {
      newStatus = 'NEEDS_CORRECTION';
      set = { status: 'NEEDS_CORRECTION', correctionNote: note, reviewedBy: ceo.id, reviewedAt: now };
    }

    // Only one decision can win. If someone else decided first, this finds nothing.
    const updated = await Property.findOneAndUpdate({ propertyId, status: 'PENDING' }, { $set: set }).select('_id').lean();
    if (!updated) {
      await removePublicCopies(publicTargets); // we lost the race, so do not leave public copies behind
      return fail(409, 'This property was already reviewed.');
    }

    const meta = {
      approve: { action: 'PROPERTY_APPROVED', type: 'APPROVED', title: 'Property approved', message: `${p.title} (${propertyId}) was approved and is now live.` },
      reject: { action: 'PROPERTY_REJECTED', type: 'REJECTED', title: 'Property rejected', message: `${propertyId} was rejected. Reason: ${note}` },
      changes: { action: 'PROPERTY_CHANGES_REQUESTED', type: 'NEEDS_CORRECTION', title: 'Correction needed', message: `${propertyId} needs a correction: ${note}` },
    }[decision];

    // The decision is already saved. A failure below must not undo it, so it is logged loudly instead.
    try {
      await audit({ actorId: ceo.id, action: meta.action, entityType: 'Property', entityId: propertyId, details: note ? { note } : undefined });
    } catch (err) {
      console.error('[AUDIT FAILED] decision was saved but not logged:', propertyId, meta.action, err);
    }
    if (p.submittedBy) {
      try {
        await notifyUser({ userId: p.submittedBy.toString(), type: meta.type, title: meta.title, message: meta.message, link: `/worker/my-uploads/${propertyId}` });
      } catch (err) {
        console.error('[review] could not notify the worker:', err);
      }
    }

    if (decision === 'approve') {
      revalidatePath('/');
      revalidatePath('/buy');
      revalidatePath(`/property/${propertyId}`);
    }
    revalidatePath('/ceo');
    revalidatePath('/ceo/approvals');
    revalidatePath('/ceo/sale-requests');

    return NextResponse.json({ ok: true, propertyId, status: newStatus }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/ceo/properties/:id/review] failed:', err);
    return fail(500, 'Could not save the decision. Please try again.');
  }
}