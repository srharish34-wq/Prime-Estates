
import bcrypt from 'bcryptjs';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { connectDB } from '@/lib/db';
import { clientIp, rateLimit } from '@/lib/rate-limit';
import User from '@/models/User';

export const dynamic = 'force-dynamic';

const MAX_PASSWORD_BYTES = 72;

const schema = z.object({
  name: z.string().trim().min(2, 'Enter your full name.').max(80, 'Name is too long.'),
  phone: z.string().trim().min(1, 'Enter your mobile number.'),
  email: z.string().trim().email('Enter a valid email address.').max(120, 'Email is too long.'),
  password: z.string()
    .min(8, 'Password must contain at least 8 characters.')
    .max(72, 'Password is too long.')
    .regex(/[A-Za-z]/, 'Password must contain a letter.')
    .regex(/[0-9]/, 'Password must contain a number.')
    .refine(
      (value) => Buffer.byteLength(value, 'utf8') <= MAX_PASSWORD_BYTES,
      'Password is too long.'
    ),
});

function errorResponse(error: string, status: number, fieldErrors?: Record<string, string>) {
  return NextResponse.json(
    { error, ...(fieldErrors ? { fieldErrors } : {}) },
    { status }
  );
}

export async function POST(req: NextRequest) {
  try {
    // Only accept requests originating from this website.
    const origin = req.headers.get('origin');

    if (!origin || new URL(origin).origin !== req.nextUrl.origin) {
      return errorResponse('Invalid request origin.', 403);
    }

    // Require JSON.
    if (!req.headers.get('content-type')?.toLowerCase().includes('application/json')) {
      return errorResponse('Please send a valid JSON request.', 415);
    }

    // Limit request body size.
    const rawBody = await req.text();

    if (Buffer.byteLength(rawBody, 'utf8') > 2048) {
      return errorResponse('Request is too large.', 413);
    }

    let body: unknown;

    try {
      body = JSON.parse(rawBody);
    } catch {
      return errorResponse('Invalid request data.', 400);
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return errorResponse('Invalid request data.', 400);
    }

    // Limit repeated signup attempts from the same IP.
    const ip = clientIp(req);
    const limit = await rateLimit(`register:ip:${ip}`, 8, 15 * 60);

    if (!limit.ok) {
      return NextResponse.json(
        { error: 'Too many signup attempts. Please wait and try again.' },
        {
          status: 429,
          headers: { 'Retry-After': String(limit.retryAfter) },
        }
      );
    }

    // Validate submitted fields.
    const parsed = schema.safeParse(body);

    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};

      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? '');
        if (field && !fieldErrors[field]) {
          fieldErrors[field] = issue.message;
        }
      }

      return errorResponse('Please check your details.', 422, fieldErrors);
    }

    const name = parsed.data.name;
    const email = parsed.data.email.toLowerCase();
    const password = parsed.data.password;

    // Normalize Indian mobile numbers to ten digits.
    let phone = parsed.data.phone.replace(/\D/g, '');

    if (phone.length === 12 && phone.startsWith('91')) {
      phone = phone.slice(2);
    } else if (phone.length === 11 && phone.startsWith('0')) {
      phone = phone.slice(1);
    }

    if (!/^[6-9]\d{9}$/.test(phone)) {
      return errorResponse(
        'Please check your details.',
        422,
        { phone: 'Enter a valid 10-digit Indian mobile number.' }
      );
    }

    await connectDB();

    // Prevent duplicate email or mobile registrations.
    const existingUser = await User.findOne({
      $or: [{ email }, { phone }],
    }).select('_id email phone').lean();

    if (existingUser) {
      return errorResponse(
        'An account with this email or mobile number already exists.',
        409
      );
    }

    // Hash the password using the same settings as staff account creation.
    const passwordHash = await bcrypt.hash(password, 12);

    // Public registration can ONLY create CUSTOMER accounts.
    await User.create({
      name,
      email,
      phone,
      passwordHash,
      role: 'CUSTOMER',
      isActive: true,
      mustChangePassword: false,
    });

    return NextResponse.json(
      { ok: true },
      { status: 201 }
    );
  } catch (error) {
    // Handle a duplicate-key race condition safely.
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === 11000
    ) {
      return errorResponse(
        'An account with this email or mobile number already exists.',
        409
      );
    }

    console.error('[register] Customer registration failed:', error);

    return errorResponse(
      'Unable to create your account right now. Please try again.',
      500
    );
  }
}
