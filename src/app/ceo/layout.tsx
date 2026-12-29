import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import CeoSidebar from '@/components/layout/CeoSidebar';
import { connectDB } from '@/lib/db';
import { requireCeo } from '@/lib/rbac';
import Enquiry from '@/models/Enquiry';
import JvLead from '@/models/JvLead';
import Property from '@/models/Property';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { default: 'CEO Admin', template: '%s | CEO Admin' },
  robots: { index: false, follow: false, nocache: true },
};

/** A failed counter must never break the whole panel, so errors become 0. */
async function safeCount(label: string, run: () => Promise<number>): Promise<number> {
  try {
    await connectDB();
    return await run();
  } catch (err) {
    console.error(`[ceo layout] ${label} count failed:`, err);
    return 0;
  }
}

export default async function CeoLayout({ children }: { children: ReactNode }) {
  // Redirects to /login or /account-disabled when the person is not an active CEO.
  const user = await requireCeo();

  const [approvals, saleRequests, enquiries, jvLeads] = await Promise.all([
    safeCount('approvals', () => Property.countDocuments({ status: 'PENDING', source: { $ne: 'customer' } })),
    safeCount('sale requests', () => Property.countDocuments({ status: 'PENDING', source: 'customer' })),
    safeCount('enquiries', () => Enquiry.countDocuments({ status: 'NEW' })),
    safeCount('jv leads', () => JvLead.countDocuments({ status: 'NEW' })),
  ]);

  return (
    <div className="min-h-screen bg-mist lg:flex">
      <CeoSidebar
        user={{ name: user.name, email: user.email }}
        pending={{ approvals, saleRequests, leads: enquiries + jvLeads }}
      />
      <main id="main" className="min-w-0 flex-1">
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">{children}</div>
      </main>
    </div>
  );
}