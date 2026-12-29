import NextAuth from 'next-auth';
import { authOptions } from '@/lib/auth';

// Login uses bcrypt and MongoDB, so this route must run on the Node.js runtime.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const handler = NextAuth(authOptions);

export { handler as GET, handler as POST };