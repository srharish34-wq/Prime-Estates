import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import type { NextAuthOptions } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import { connectDB } from '@/lib/db';
import { rateLimit } from '@/lib/rate-limit';
import User from '@/models/User';

/**
 * Login for customers, workers and the CEO (one door).
 *  - The person types an email OR a 10-digit mobile number, plus a password.
 *  - The signed login cookie carries { id, role, mustChangePassword, isActive } (middleware.ts reads it).
 *  - The login form understands two special errors: RATE_LIMITED and ACCOUNT_DISABLED.
 *  - A wrong email and a wrong password give the SAME answer, so nobody can find out which accounts exist.
 * Pages and APIs never trust this cookie alone. They check the database again (lib/rbac.ts).
 */

type Role = 'CUSTOMER' | 'WORKER' | 'CEO';
const ROLES: Role[] = ['CUSTOMER', 'WORKER', 'CEO'];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_PASSWORD = 72; // bcrypt ignores everything after 72 characters

const WINDOW_SEC = 15 * 60;
const MAX_PER_IP = 40; // an office full of workers can share one internet address
const MAX_PER_IP_AND_ACCOUNT = 10;

interface Identifier {
  kind: 'email' | 'phone';
  value: string;
}

function normalizeIdentifier(raw: string): Identifier | null {
  const v = raw.trim();
  if (!v || v.length > 120) return null;
  if (v.includes('@')) {
    const email = v.toLowerCase();
    return EMAIL.test(email) ? { kind: 'email', value: email } : null;
  }
  let d = v.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? { kind: 'phone', value: d } : null;
}

/** NextAuth gives plain headers here (not a Request), so the address is read by hand. */
function ipFrom(headers: Record<string, unknown> | undefined): string {
  const forwarded = headers?.['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? String(forwarded[0] ?? '') : String(forwarded ?? '')).split(',')[0].trim();
  const real = String(headers?.['x-real-ip'] ?? '').trim();
  return (first || real || 'unknown').slice(0, 64);
}

// A password check against an unknown account still takes the same time as a real one.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= bcrypt.hash(randomBytes(16).toString('hex'), 12));

interface RawUser {
  _id: { toString(): string };
  name: string;
  email?: string;
  role: string;
  passwordHash?: string;
  isActive?: boolean;
  mustChangePassword?: boolean;
}

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  session: { strategy: 'jwt', maxAge: 12 * 60 * 60 },
  jwt: { maxAge: 12 * 60 * 60 },
  pages: { signIn: '/login', error: '/login' },

  providers: [
    CredentialsProvider({
      name: 'Email or mobile',
      credentials: {
        identifier: { label: 'Email or mobile', type: 'text' },
        password: { label: 'Password', type: 'password' },
      },

      async authorize(credentials, req) {
        const rawId = typeof credentials?.identifier === 'string' ? credentials.identifier : '';
        const password = typeof credentials?.password === 'string' ? credentials.password : '';
        const identifier = normalizeIdentifier(rawId);

        // Guessing passwords is slowed down per internet address, and per address + account.
        const ip = ipFrom(req?.headers as Record<string, unknown> | undefined);
        const account = identifier?.value ?? rawId.trim().toLowerCase().slice(0, 60);
        const [byIp, byPair] = await Promise.all([
          rateLimit(`login:ip:${ip}`, MAX_PER_IP, WINDOW_SEC),
          rateLimit(`login:pair:${ip}:${account}`, MAX_PER_IP_AND_ACCOUNT, WINDOW_SEC),
        ]);
        if (!byIp.ok || !byPair.ok) throw new Error('RATE_LIMITED');

        if (!identifier || !password || password.length > MAX_PASSWORD) return null;

        await connectDB();
        const user = await User.findOne(identifier.kind === 'email' ? { email: identifier.value } : { phone: identifier.value })
          .select('+passwordHash')
          .lean<RawUser | null>();

        const matches = await bcrypt.compare(password, user?.passwordHash || (await getDummyHash()));
        if (!user || !user.passwordHash || !matches) return null;

        // Only someone who knows the right password learns that the account is switched off.
        if (user.isActive === false) throw new Error('ACCOUNT_DISABLED');

        const role = ROLES.find((r) => r === user.role);
        if (!role) return null;

        return {
          id: user._id.toString(),
          name: user.name,
          email: user.email ?? null,
          role,
          mustChangePassword: !!user.mustChangePassword,
          isActive: true,
        };
      },
    }),
  ],

  callbacks: {
    async jwt({ token, user }) {
      // "user" exists only at the moment of login. After that the token is just carried along.
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.mustChangePassword = user.mustChangePassword;
        token.isActive = user.isActive;
      }
      return token;
    },

    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id ?? '';
        session.user.role = token.role;
        session.user.mustChangePassword = !!token.mustChangePassword;
      }
      return session;
    },
  },
};