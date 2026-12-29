import { NextResponse, type NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';

/**
 * Route guard for the three portals on ONE domain:
 *   /          -> public customer website
 *   /worker/*  -> WORKER only
 *   /ceo/*     -> CEO only
 *
 * This is the first line of defence. Every API route must ALSO call
 * requireRole() (src/lib/rbac.ts), which re-checks the user in the database
 * (so a disabled worker is blocked immediately, even with a valid token).
 */

type Role = 'CUSTOMER' | 'WORKER' | 'CEO';

const HOME: Record<Role, string> = { CUSTOMER: '/', WORKER: '/worker', CEO: '/ceo' };

// Pages/APIs a worker may use while a password change is still required.
const PASSWORD_CHANGE_ALLOWED = ['/worker/profile', '/api/worker/profile'];

const isUnder = (path: string, base: string) => path === base || path.startsWith(base + '/');

function deny(status: 401 | 403, error: string) {
  return NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const isApi = isUnder(pathname, '/api');

  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
  const role = token?.role as Role | undefined;
  const isActive = token?.isActive !== false;
  const loggedIn = Boolean(token && role && isActive);

  // Already signed in? Send people to their own portal instead of the login page.
  if (pathname === '/login' || pathname === '/signup') {
    return loggedIn ? NextResponse.redirect(new URL(HOME[role as Role], req.url)) : NextResponse.next();
  }

  let needed: Role | null = null;
  if (isUnder(pathname, '/worker') || isUnder(pathname, '/api/worker')) needed = 'WORKER';
  if (isUnder(pathname, '/ceo') || isUnder(pathname, '/api/ceo')) needed = 'CEO';
  if (!needed) return NextResponse.next();

  // 1) Not signed in
  if (!loggedIn) {
    if (isApi) return deny(401, 'UNAUTHENTICATED');
    const url = new URL('/login', req.url);
    url.searchParams.set('callbackUrl', pathname + search);
    return NextResponse.redirect(url);
  }

  // 2) Signed in, but wrong portal
  if (role !== needed) {
    if (isApi) return deny(403, 'FORBIDDEN');
    return NextResponse.redirect(new URL(HOME[role as Role], req.url));
  }

  // 3) Worker still using the temporary password given by the CEO
  if (role === 'WORKER' && token?.mustChangePassword === true) {
    const allowed = PASSWORD_CHANGE_ALLOWED.some((p) => isUnder(pathname, p));
    if (!allowed) {
      if (isApi) return deny(403, 'PASSWORD_CHANGE_REQUIRED');
      const url = new URL('/worker/profile', req.url);
      url.searchParams.set('forcePasswordChange', '1');
      return NextResponse.redirect(url);
    }
  }

  // 4) Allowed. Stop browsers caching private pages (back button after logout).
  const res = NextResponse.next();
  res.headers.set('Cache-Control', 'private, no-store, max-age=0');
  return res;
}

export const config = {
matcher: ['/login', '/signup', '/worker/:path*', '/ceo/:path*', '/api/worker/:path*', '/api/ceo/:path*'],
};