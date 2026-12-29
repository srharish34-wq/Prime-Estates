import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { clientIp, rateLimit } from '@/lib/rate-limit';
import { EXTRA_SERVICE_DEFAULT } from '@/lib/site-config';
import ExtraService from '@/models/ExtraService';

/**
 * Public, read-only. The one extra-service banner for the home page, answered as
 *   { service: { title, content, imageUrl, buttonText, url } }   or   { service: null } when switched off.
 * The CEO edits it in /ceo/extra-service. Visitors who click it open `url` in a new tab.
 */
export const runtime = 'nodejs';

const CACHE = 'public, s-maxage=60, stale-while-revalidate=300';

interface Raw {
  title?: string;
  content?: string;
  imageUrl?: string;
  buttonText?: string;
  url?: string;
  isActive?: boolean;
}

/** Only a full https address is ever handed out as a link. */
function safeHttps(raw: string | undefined): string | null {
  try {
    const u = new URL((raw ?? '').trim());
    return u.protocol === 'https:' && u.hostname.includes('.') && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  try {
    const limit = await rateLimit(`extra:${clientIp(req)}`, 120, 60);
    if (!limit.ok) {
      return NextResponse.json(
        { error: 'Too many requests. Please wait a moment and try again.' },
        { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': String(limit.retryAfter) } },
      );
    }

    await connectDB();
    const doc = await ExtraService.findOne().lean<Raw | null>();

    // No saved record yet: the defaults from site-config.ts are used until the CEO saves one.
    const isActive = doc ? doc.isActive !== false : EXTRA_SERVICE_DEFAULT.isActive;
    if (!isActive) return NextResponse.json({ service: null }, { headers: { 'Cache-Control': CACHE } });

    const image = (doc?.imageUrl ?? '').trim();
    return NextResponse.json(
      {
        service: {
          title: doc?.title || EXTRA_SERVICE_DEFAULT.title,
          content: doc?.content || EXTRA_SERVICE_DEFAULT.content,
          imageUrl: image.startsWith('https://') ? image : '',
          buttonText: doc?.buttonText || EXTRA_SERVICE_DEFAULT.buttonText,
          url: safeHttps(doc?.url) ?? EXTRA_SERVICE_DEFAULT.url,
        },
      },
      { headers: { 'Cache-Control': CACHE } },
    );
  } catch (err) {
    console.error('[api/extra-service] failed:', err);
    return NextResponse.json(
      { error: 'Could not load this service. Please try again.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}