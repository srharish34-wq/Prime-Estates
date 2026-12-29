import { cache } from 'react';
import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import User from '@/models/User';

/**
 * Who is asking, and are they allowed?
 * The login cookie only says who someone WAS at login. Everything here asks the database again,
 * so a worker the CEO has just switched off is stopped on their very next click.
 *
 *   requireRole('CEO') / requireCeo()   for pages and server actions. Sends the person away if not allowed.
 *   requireApiRole('WORKER')            for API routes. Returns null (never redirects) so the route can answer in JSON.
 *   getCurrentUser()                    who is signed in, if anyone. Never redirects.
 */

export type Role = 'CUSTOMER' | 'WORKER' | 'CEO';

export interface ApiUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  workerId: string;
  mustChangePassword: boolean;
}

const ROLES: Role[] = ['CUSTOMER', 'WORKER', 'CEO'];
const HOME: Record<Role, string> = { CUSTOMER: '/', WORKER: '/worker', CEO: '/ceo' };
const OBJECT_ID = /^[a-f\d]{24}$/i;

interface RawUser {
  _id: { toString(): string };
  name?: string;
  email?: string;
  role: string;
  workerId?: string;
  isActive?: boolean;
  mustChangePassword?: boolean;
}

type Lookup = { state: 'ok'; user: ApiUser } | { state: 'anonymous' } | { state: 'blocked' };

async function lookup(): Promise<Lookup> {
  const session = await getServerSession(authOptions);
  const id = session?.user?.id;
  if (!id || !OBJECT_ID.test(id)) return { state: 'anonymous' };

  await connectDB();
  const u = await User.findById(id).select('name email role workerId isActive mustChangePassword').lean<RawUser | null>();

  // Removed, switched off, or an unknown role: treated as blocked.
  if (!u || u.isActive === false) return { state: 'blocked' };
  const role = ROLES.find((r) => r === u.role);
  if (!role) return { state: 'blocked' };

  return {
    state: 'ok',
    user: {
      id: u._id.toString(),
      name: u.name ?? '',
      email: u.email ?? '',
      role,
      workerId: u.workerId ?? '',
      mustChangePassword: !!u.mustChangePassword,
    },
  };
}

/** The signed-in, active user, or null. Never redirects. */
export async function getCurrentUser(): Promise<ApiUser | null> {
  const found = await lookup();
  return found.state === 'ok' ? found.user : null;
}

/**
 * For API routes. Null means "not allowed": the route answers 401 in JSON.
 * A database problem is NOT hidden here. It is thrown, and the route's own try/catch answers 500.
 */
export async function requireApiRole(role: Role): Promise<ApiUser | null> {
  const found = await lookup();
  return found.state === 'ok' && found.user.role === role ? found.user : null;
}

/**
 * For pages and server actions. Returns the user, or sends the visitor away:
 *   not logged in        -> the login page (and back here afterwards)
 *   switched off         -> /account-disabled (which has a log out button)
 *   wrong kind of user   -> their own portal
 * Cached per request, so a layout and its page share one database lookup.
 */
export const requireRole = cache(async (role: Role): Promise<ApiUser> => {
  const found = await lookup();

  if (found.state === 'anonymous') redirect(`/login?callbackUrl=${encodeURIComponent(HOME[role])}`);
  if (found.state === 'blocked') redirect('/account-disabled');
  if (found.user.role !== role) redirect(HOME[found.user.role]);

  return found.user;
});

export const requireCeo = () => requireRole('CEO');