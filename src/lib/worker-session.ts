import { cache } from 'react';
import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import User from '@/models/User';

export interface WorkerUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  workerId: string;
  mustChangePassword: boolean;
  createdAt: string;
}

interface RawUser {
  _id: { toString(): string };
  name: string;
  email?: string;
  phone?: string;
  workerId?: string;
  role: string;
  isActive?: boolean;
  mustChangePassword?: boolean;
  createdAt: Date;
}

/** Cached per request, so the layout and the page share one database lookup. */
export const requireWorker = cache(async (): Promise<WorkerUser> => {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect('/login?callbackUrl=/worker');
  if (session.user.role !== 'WORKER') redirect(session.user.role === 'CEO' ? '/ceo' : '/');

  await connectDB();
  const u = await User.findById(session.user.id)
    .select('name email phone workerId role isActive mustChangePassword createdAt')
    .lean<RawUser | null>();

  // Disabled or removed account: show a page that signs the person out (avoids a redirect loop).
  if (!u || u.role !== 'WORKER' || u.isActive === false) redirect('/account-disabled');

  return {
    id: u._id.toString(),
    name: u.name,
    email: u.email ?? '',
    phone: u.phone ?? '',
    workerId: u.workerId ?? '',
    mustChangePassword: !!u.mustChangePassword,
    createdAt: new Date(u.createdAt).toISOString(),
  };
});