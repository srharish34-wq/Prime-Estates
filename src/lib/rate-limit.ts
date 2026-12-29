import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';

/**
 * Slows down people who send too many requests (spam, password guessing, scraping).
 *
 *   const r = await rateLimit('enquiry:ip:1.2.3.4', 10, 600);   // 10 requests per 10 minutes
 *   if (!r.ok) -> answer 429 and tell the person to wait r.retryAfter seconds
 *
 * How it counts: one small record per key and time window in the "ratelimits" collection of your
 * MongoDB (created automatically, no model file needed). Because the numbers live in the database,
 * every server copy shares them. MongoDB deletes old records by itself within a minute or two.
 *
 * It NEVER throws. If the database cannot be reached, the request is allowed (and the problem is logged),
 * so a database hiccup can never lock visitors or the CEO out of the website.
 */

export interface RateLimitResult {
  ok: boolean;
  /** Seconds to wait before trying again. 0 when the request is allowed. */
  retryAfter: number;
}

interface Doc {
  _id: string;
  count: number;
  expireAt: Date;
}

const COLLECTION = 'ratelimits';
const MAX_KEY = 150;

let indexStarted = false;

async function getCollection() {
  await connectDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB is not connected.');
  const col = db.collection<Doc>(COLLECTION);

  // The "delete when expired" rule is set up once per server copy, in the background.
  if (!indexStarted) {
    indexStarted = true;
    col.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }).catch((err) => {
      indexStarted = false; // try again on a later request
      console.error('[rate-limit] could not create the cleanup index:', err);
    });
  }
  return col;
}

/** Long keys (for example a user-typed email) are shortened to a fixed-size fingerprint. */
const shorten = (key: string) => (key.length > MAX_KEY ? `h:${createHash('sha256').update(key).digest('hex')}` : key);

/** Adds 1 to the counter and returns the new count. */
async function increment(col: Awaited<ReturnType<typeof getCollection>>, id: string, expireAt: Date): Promise<number> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await col.findOneAndUpdate({ _id: id }, { $inc: { count: 1 }, $setOnInsert: { expireAt } }, { upsert: true, returnDocument: 'after' });
      // Newer database drivers return the record itself, older ones wrap it in { value }.
      const raw = res as unknown;
      const doc = (raw && typeof raw === 'object' && 'value' in (raw as object) ? (raw as { value: Doc | null }).value : raw) as Doc | null;
      return doc?.count ?? 1;
    } catch (err) {
      // Two requests created the very first record at the same instant. The second one simply counts again.
      if (attempt === 0 && (err as { code?: number } | null)?.code === 11000) continue;
      throw err;
    }
  }
  return 1;
}

export async function rateLimit(key: string, limit: number, windowSec: number): Promise<RateLimitResult> {
  const max = Math.max(1, Math.floor(Number(limit) || 1));
  const win = Math.max(1, Math.floor(Number(windowSec) || 1));

  try {
    const col = await getCollection();
    const windowMs = win * 1000;
    const now = Date.now();
    const bucket = Math.floor(now / windowMs);
    const windowEnd = (bucket + 1) * windowMs;

    // The window length is part of the name, so the same key used with two different windows never mixes.
    const id = `${shorten(String(key ?? ''))}|${win}|${bucket}`;
    const count = await increment(col, id, new Date(windowEnd + 60_000));

    if (count > max) return { ok: false, retryAfter: Math.max(1, Math.ceil((windowEnd - now) / 1000)) };
    return { ok: true, retryAfter: 0 };
  } catch (err) {
    console.error('[rate-limit] could not check, so the request is allowed:', err);
    return { ok: true, retryAfter: 0 };
  }
}

/* ---------- who is asking? ---------- */

function stripPort(value: string): string {
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(value); // [2001:db8::1]:443
  if (bracketed) return bracketed[1];
  const v4 = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(value); // 1.2.3.4:5678
  return v4 ? v4[1] : value;
}

/** One person can have billions of IPv6 addresses, so those are grouped by their first 64 bits. */
function v6Prefix(ip: string): string {
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip); // an IPv4 address written in IPv6 form
  if (mapped) return mapped[1];
  if (ip.includes('.')) return ip.toLowerCase();

  const [head, tail] = ip.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const groups = ip.includes('::') ? [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  return `${groups.slice(0, 4).map((g) => (g.replace(/^0+/, '') || '0').toLowerCase()).join(':')}::/64`;
}

/**
 * The visitor's internet address, for use inside a rate-limit key.
 * Behind Vercel, x-forwarded-for always holds the real visitor address (Vercel overwrites it).
 * An unreadable address becomes "unknown", which all share one counter.
 */
export function clientIp(req: Request): string {
  const forwarded = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
  const real = (req.headers.get('x-real-ip') ?? '').trim();
  const raw = stripPort(forwarded || real).split('%')[0]; // "%eth0" zone names are dropped

  const kind = isIP(raw);
  if (kind === 4) return raw;
  if (kind === 6) return v6Prefix(raw);
  return 'unknown';
}