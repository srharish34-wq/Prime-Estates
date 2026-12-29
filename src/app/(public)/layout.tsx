
import type { ReactNode } from 'react';
import { MessageCircle, Phone } from 'lucide-react';
import SiteHeader from '@/components/layout/SiteHeader';
import SiteFooter from '@/components/layout/SiteFooter';
import { getLogoUrl, getSiteSettings } from '@/lib/images';
import EnquiryPopup from '@/components/home/EnquiryPopup';

export const revalidate = 300;

export default async function PublicLayout({ children }: { children: ReactNode }) {
  const [logoUrl, settings] = await Promise.all([
    getLogoUrl(),
    getSiteSettings(),
  ]);

  const contact = {
    phones: settings.phones,
    whatsapp: settings.whatsapp,
    email: settings.email,
    hours: settings.hours,
  };

  const waText = encodeURIComponent(
    'Hello Prime Estates, I would like to know more about your properties.'
  );

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-navy-900 focus:shadow-premium"
      >
        Skip to content
      </a>

      <SiteHeader logoUrl={logoUrl} contact={contact} />

      <EnquiryPopup />


      <main id="main" className="min-h-[60vh]">
        {children}
      </main>

      <SiteFooter logoUrl={logoUrl} contact={contact} />

      {/* Floating quick-contact buttons */}
      <div className="fixed bottom-5 right-5 z-40 flex flex-col gap-3">
        <a
          href={`tel:+91${contact.phones[0]}`}
          aria-label="Call Prime Estates"
          className="flex h-12 w-12 items-center justify-center rounded-full bg-navy-900 text-white shadow-premium transition hover:scale-105 lg:hidden"
        >
          <Phone className="h-5 w-5" />
        </a>

        <a
          href={`https://wa.me/${contact.whatsapp}?text=${waText}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Chat on WhatsApp"
          className="flex h-12 w-12 items-center justify-center rounded-full bg-[#25D366] text-white shadow-premium transition hover:scale-105"
        >
          <MessageCircle className="h-6 w-6" />
        </a>
      </div>
    </>
  );
}
