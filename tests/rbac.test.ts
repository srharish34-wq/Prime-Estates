import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { middleware } from '../middleware';
import { requireApiRole, requireRole } from '@/lib/rbac';

/**
 * Proves that customers, workers and the CEO cannot enter each other's areas.
 * Three layers are checked:
 *   1. middleware.ts   the first gate (pages and API addresses)
 *   2. lib/rbac.ts     asks the database again, so a switched-off account is stopped at once
 *   3. the source code every CEO / worker page and API route must ask for the right role
 * The database and the login library are replaced by stand-ins, so nothing real is touched.
 */

const mocks = vi.hoisted(() => ({
  getToken: vi.fn(),
  getServerSession: vi.fn(),
  findById: vi.fn(),
  connectDB: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock('next-auth/jwt', () => ({ getToken: mocks.getToken }));
vi.mock('next-auth', () => ({ getServerSession: mocks.getServerSession }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/db', () => ({ connectDB: mocks.connectDB }));
vi.mock('@/models/User', () => ({ default: { findById: mocks.findById } }));
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
// rbac.ts wraps requireRole in React's cache(). Plain React (outside Next.js) does not have it.
vi.mock('react', () => ({ cache: <T>(fn: T) => fn }));

type Role = 'CUSTOMER' | 'WORKER' | 'CEO';
const ID: Record<Role, string> = {
  CUSTOMER: '64b7f0c2a1b2c3d4e5f60003',
  WORKER: '64b7f0c2a1b2c3d4e5f60002',
  CEO: '64b7f0c2a1b2c3d4e5f60001',
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.connectDB.mockResolvedValue(undefined);
  // In Next.js, redirect() stops the page by throwing. The stand-in does the same and keeps the address.
  mocks.redirect.mockImplementation((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  });
});

/* ====================== 1. middleware.ts ====================== */

function signedInAs(role: Role | null, extra: Record<string, unknown> = {}) {
  mocks.getToken.mockResolvedValue(role ? { id: ID[role], role, isActive: true, mustChangePassword: false, ...extra } : null);
}

const run = (address: string) => middleware(new NextRequest(`http://localhost:3000${address}`));
/** True when the middleware lets the request continue to the page. */
const passes = (res: Response) => res.headers.get('x-middleware-next') === '1';
/** Where a redirect points, as "/path?query". null when it is not a redirect. */
function sentTo(res: Response): string | null {
  const location = res.headers.get('location');
  if (!location) return null;
  const url = new URL(location);
  return url.pathname + url.search;
}

describe('middleware: who may open which address', () => {
  const WRONG_PORTAL: [Role, string, string][] = [
    ['CUSTOMER', '/worker', '/'],
    ['CUSTOMER', '/worker/new-property', '/'],
    ['CUSTOMER', '/ceo', '/'],
    ['CUSTOMER', '/ceo/properties', '/'],
    ['WORKER', '/ceo', '/worker'],
    ['WORKER', '/ceo/approvals/PE-2026-00124', '/worker'],
    ['WORKER', '/ceo/sold-out', '/worker'],
    ['CEO', '/worker', '/ceo'],
    ['CEO', '/worker/my-uploads', '/ceo'],
  ];

  it.each(WRONG_PORTAL)('a %s who opens %s is sent to %s', async (role, address, home) => {
    signedInAs(role);
    const res = await run(address);
    expect(passes(res)).toBe(false);
    expect(sentTo(res)).toBe(home);
  });

  it('a visitor who is not logged in goes to the login page and comes back afterwards', async () => {
    signedInAs(null);
    expect(sentTo(await run('/ceo'))).toBe('/login?callbackUrl=%2Fceo');
    expect(sentTo(await run('/worker/drafts'))).toBe('/login?callbackUrl=%2Fworker%2Fdrafts');
    expect(sentTo(await run('/ceo/staff?x=1'))).toBe('/login?callbackUrl=%2Fceo%2Fstaff%3Fx%3D1');
  });

  it('the right person is let in, and the private page is never cached', async () => {
    const OK: [Role, string][] = [
      ['WORKER', '/worker'],
      ['WORKER', '/worker/drafts'],
      ['WORKER', '/api/worker/properties'],
      ['CEO', '/ceo'],
      ['CEO', '/ceo/sold-out'],
      ['CEO', '/api/ceo/staff'],
    ];
    for (const [role, address] of OK) {
      signedInAs(role);
      const res = await run(address);
      expect(passes(res), `${role} should open ${address}`).toBe(true);
      expect(res.headers.get('cache-control')).toContain('no-store');
    }
  });

  it('public pages stay open to everybody', async () => {
    signedInAs(null);
    for (const address of ['/', '/buy', '/property/PE-2026-00124', '/sell', '/api/properties', '/api/enquiries', '/api/locations']) {
      expect(passes(await run(address)), address).toBe(true);
    }
  });

  it('only exact portal addresses are protected, not look-alikes', async () => {
    signedInAs(null);
    expect(passes(await run('/workers-wanted'))).toBe(true);
    expect(passes(await run('/ceo-message'))).toBe(true);
  });

  it('a switched-off token counts as logged out', async () => {
    signedInAs('CEO', { isActive: false });
    expect(sentTo(await run('/ceo'))).toBe('/login?callbackUrl=%2Fceo');
    const api = await run('/api/ceo/staff');
    expect(api.status).toBe(401);
  });

  it('a token with an unknown role is never let in', async () => {
    mocks.getToken.mockResolvedValue({ id: ID.CEO, role: 'ADMIN', isActive: true });
    expect(passes(await run('/ceo'))).toBe(false);
    expect(passes(await run('/worker'))).toBe(false);
    expect(passes(await run('/api/ceo/staff'))).toBe(false);
  });

  it('logged-in people are sent from the login page to their own portal', async () => {
    const HOME: [Role, string][] = [
      ['CEO', '/ceo'],
      ['WORKER', '/worker'],
      ['CUSTOMER', '/'],
    ];
    for (const [role, home] of HOME) {
      signedInAs(role);
      expect(sentTo(await run('/login'))).toBe(home);
    }
    signedInAs(null);
    expect(passes(await run('/login'))).toBe(true);
  });
});

describe('middleware: API addresses answer in JSON', () => {
  it.each(['/api/ceo/staff', '/api/worker/properties'])('no login at %s gives 401', async (address) => {
    signedInAs(null);
    const res = await run(address);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'UNAUTHENTICATED' });
  });

  const WRONG_API: [Role, string][] = [
    ['CUSTOMER', '/api/ceo/staff'],
    ['WORKER', '/api/ceo/staff'],
    ['WORKER', '/api/ceo/properties/PE-2026-00124/owner'],
    ['WORKER', '/api/ceo/properties/PE-2026-00124/sold'],
    ['CUSTOMER', '/api/worker/properties'],
    ['CEO', '/api/worker/properties'],
  ];

  it.each(WRONG_API)('a %s calling %s gets 403', async (role, address) => {
    signedInAs(role);
    const res = await run(address);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'FORBIDDEN' });
  });
});

describe('middleware: a worker who still has the temporary password', () => {
  it('can only open the profile page until the password is changed', async () => {
    signedInAs('WORKER', { mustChangePassword: true });
    expect(sentTo(await run('/worker'))).toBe('/worker/profile?forcePasswordChange=1');
    expect(sentTo(await run('/worker/new-property'))).toBe('/worker/profile?forcePasswordChange=1');
    expect(passes(await run('/worker/profile'))).toBe(true);
  });

  it('cannot use the API either, except to change the password', async () => {
    signedInAs('WORKER', { mustChangePassword: true });
    const blocked = await run('/api/worker/properties');
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toEqual({ error: 'PASSWORD_CHANGE_REQUIRED' });
    expect(passes(await run('/api/worker/profile'))).toBe(true);
  });

  it('does not affect the CEO', async () => {
    signedInAs('CEO', { mustChangePassword: true });
    expect(passes(await run('/ceo'))).toBe(true);
  });
});

/* ====================== 2. lib/rbac.ts ====================== */

function dbUser(role: string, extra: Record<string, unknown> = {}) {
  const id = ID[role as Role] ?? ID.CUSTOMER;
  return {
    _id: { toString: () => id },
    name: `Test ${role}`,
    email: `${role.toLowerCase()}@example.com`,
    role,
    workerId: role === 'WORKER' ? 'W-001' : '',
    isActive: true,
    mustChangePassword: false,
    ...extra,
  };
}

/** The login cookie says this person is `role`, and the database record is `extra` on top of the normal one. */
function sessionFor(role: Role, extra: Record<string, unknown> = {}) {
  mocks.getServerSession.mockResolvedValue({ user: { id: ID[role], role } });
  mocks.findById.mockReturnValue({ select: () => ({ lean: () => Promise.resolve(dbUser(role, extra)) }) });
}

describe('rbac.ts asks the database again (API routes)', () => {
  it('lets in the right role, with the details the routes need', async () => {
    sessionFor('WORKER');
    await expect(requireApiRole('WORKER')).resolves.toMatchObject({ id: ID.WORKER, role: 'WORKER', workerId: 'W-001', mustChangePassword: false });
  });

  it('a worker is not a CEO, and a CEO is not a worker', async () => {
    sessionFor('WORKER');
    await expect(requireApiRole('CEO')).resolves.toBeNull();
    sessionFor('CEO');
    await expect(requireApiRole('WORKER')).resolves.toBeNull();
  });

  it('a customer cannot use CEO or worker APIs', async () => {
    sessionFor('CUSTOMER');
    await expect(requireApiRole('CEO')).resolves.toBeNull();
    await expect(requireApiRole('WORKER')).resolves.toBeNull();
  });

  it('nobody logged in gives null and the database is not even asked', async () => {
    mocks.getServerSession.mockResolvedValue(null);
    await expect(requireApiRole('CEO')).resolves.toBeNull();
    expect(mocks.findById).not.toHaveBeenCalled();
  });

  it('a login with a broken id is refused without asking the database', async () => {
    mocks.getServerSession.mockResolvedValue({ user: { id: 'not-a-real-id', role: 'CEO' } });
    await expect(requireApiRole('CEO')).resolves.toBeNull();
    expect(mocks.findById).not.toHaveBeenCalled();
  });

  it('a worker the CEO switched off is stopped even though their cookie is still valid', async () => {
    sessionFor('WORKER', { isActive: false });
    await expect(requireApiRole('WORKER')).resolves.toBeNull();
  });

  it('a deleted account is stopped', async () => {
    mocks.getServerSession.mockResolvedValue({ user: { id: ID.WORKER, role: 'WORKER' } });
    mocks.findById.mockReturnValue({ select: () => ({ lean: () => Promise.resolve(null) }) });
    await expect(requireApiRole('WORKER')).resolves.toBeNull();
  });

  it('the role in the database wins over the role in the cookie', async () => {
    // The cookie still says CEO, but the database says this person is now only a customer.
    mocks.getServerSession.mockResolvedValue({ user: { id: ID.CEO, role: 'CEO' } });
    mocks.findById.mockReturnValue({ select: () => ({ lean: () => Promise.resolve(dbUser('CUSTOMER')) }) });
    await expect(requireApiRole('CEO')).resolves.toBeNull();
  });

  it('an unknown role in the database is refused', async () => {
    mocks.getServerSession.mockResolvedValue({ user: { id: ID.CEO, role: 'CEO' } });
    mocks.findById.mockReturnValue({ select: () => ({ lean: () => Promise.resolve(dbUser('SUPERUSER')) }) });
    await expect(requireApiRole('CEO')).resolves.toBeNull();
  });

  it('a database problem is not hidden as "not allowed"', async () => {
    mocks.getServerSession.mockResolvedValue({ user: { id: ID.CEO, role: 'CEO' } });
    mocks.connectDB.mockRejectedValue(new Error('db down'));
    await expect(requireApiRole('CEO')).rejects.toThrow('db down');
  });
});

describe('rbac.ts sends people to the right place (pages)', () => {
  it('a visitor who is not logged in goes to the login page', async () => {
    mocks.getServerSession.mockResolvedValue(null);
    await expect(requireRole('CEO')).rejects.toThrow('REDIRECT:/login?callbackUrl=%2Fceo');
    await expect(requireRole('WORKER')).rejects.toThrow('REDIRECT:/login?callbackUrl=%2Fworker');
  });

  it('a switched-off account goes to the "account unavailable" page', async () => {
    sessionFor('WORKER', { isActive: false });
    await expect(requireRole('WORKER')).rejects.toThrow('REDIRECT:/account-disabled');
  });

  const WRONG: [Role, Role, string][] = [
    ['WORKER', 'CEO', '/worker'],
    ['CUSTOMER', 'CEO', '/'],
    ['CUSTOMER', 'WORKER', '/'],
    ['CEO', 'WORKER', '/ceo'],
  ];

  it.each(WRONG)('a %s asking for the %s area is sent to %s', async (actual, wanted, home) => {
    sessionFor(actual);
    await expect(requireRole(wanted)).rejects.toThrow(`REDIRECT:${home}`);
  });

  it('the right person gets their details back', async () => {
    sessionFor('CEO');
    await expect(requireRole('CEO')).resolves.toMatchObject({ id: ID.CEO, role: 'CEO' });
  });
});

/* ====================== 3. the source code itself ====================== */

const SRC = fileURLToPath(new URL('../src', import.meta.url));

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}
const rel = (file: string) => path.relative(SRC, file).split(path.sep).join('/');
const filesIn = (folder: string, match: RegExp) => walk(path.join(SRC, folder)).filter((f) => match.test(rel(f)));
const read = (file: string) => readFileSync(file, 'utf8');

describe('every protected file asks for the right role', () => {
  it('every CEO API route checks that the caller is the CEO', () => {
    const routes = filesIn('app/api/ceo', /\/route\.ts$/);
    expect(routes.length).toBeGreaterThanOrEqual(10);
    const missing = routes.filter((f) => !read(f).includes("requireApiRole('CEO')")).map(rel);
    expect(missing).toEqual([]);
  });

  it('every worker API route checks that the caller is a worker', () => {
    const routes = filesIn('app/api/worker', /\/route\.ts$/);
    expect(routes.length).toBeGreaterThanOrEqual(4);
    const missing = routes.filter((f) => !read(f).includes("requireApiRole('WORKER')")).map(rel);
    expect(missing).toEqual([]);
  });

  it('every CEO page and layout checks for the CEO', () => {
    const pages = filesIn('app/ceo', /\/(page|layout)\.tsx$/);
    expect(pages.length).toBeGreaterThanOrEqual(12);
    const missing = pages.filter((f) => !/requireCeo\(/.test(read(f))).map(rel);
    expect(missing).toEqual([]);
  });

  it('every worker page and layout checks for a worker', () => {
    const pages = filesIn('app/worker', /\/(page|layout)\.tsx$/);
    expect(pages.length).toBeGreaterThanOrEqual(7);
    const missing = pages.filter((f) => !/requireWorker\(/.test(read(f))).map(rel);
    expect(missing).toEqual([]);
  });

  it('every server action in the CEO pages checks for the CEO before doing anything', () => {
    const pages = filesIn('app/ceo', /\.tsx$/);
    const problems: string[] = [];
    let actions = 0;

    for (const file of pages) {
      const source = read(file);
      for (const match of source.matchAll(/'use server'/g)) {
        actions += 1;
        const start = match.index ?? 0;
        const window = source.slice(start, start + 400);
        // The three decision actions on the approval page hand over to decide(), which is checked below.
        if (!/requireCeo\(\)/.test(window) && !/\bdecide\(/.test(window)) problems.push(`${rel(file)} (character ${start})`);
      }
      const decideAt = source.indexOf('async function decide(');
      if (decideAt >= 0 && !/requireCeo\(\)/.test(source.slice(decideAt, decideAt + 300))) {
        problems.push(`${rel(file)}: decide() does not check the CEO first`);
      }
    }

    expect(actions).toBeGreaterThan(10);
    expect(problems).toEqual([]);
  });

  it('public pages never use the admin or worker role checks', () => {
    const pages = filesIn('app/(public)', /\.tsx?$/);
    expect(pages.length).toBeGreaterThan(10);
    const offenders = pages.filter((f) => /requireCeo|requireWorker|requireApiRole/.test(read(f))).map(rel);
    expect(offenders).toEqual([]);
  });
});