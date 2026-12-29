import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans, Playfair_Display } from 'next/font/google';
import { Toaster } from 'sonner';
import { SITE } from '@/lib/site-config';
import './globals.css';

const sans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
});

const display = Playfair_Display({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
});

const base = SITE.url.replace(/\/$/, '');
const title = `${SITE.name} | ${SITE.tagline}`;
const ogImage = '/assets/og-image.jpg'; // put a 1200x630 image at public/assets/og-image.jpg

export const metadata: Metadata = {
  metadataBase: new URL(base),
  title: { default: title, template: `%s | ${SITE.name}` },
  description: SITE.description,
  applicationName: SITE.name,
  keywords: [
    'real estate Coimbatore',
    'buy property Coimbatore',
    'sell property',
    'commercial property',
    'industrial land',
    'plots in Coimbatore',
    'joint venture land',
    'Prime Estates',
    'Tamil Nadu',
    'Kerala',
    'Karnataka',
    'Telangana',
    'Maharashtra',
  ],
  authors: [{ name: SITE.name }],
  creator: SITE.name,
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    url: base,
    siteName: SITE.name,
    title,
    description: SITE.description,
    images: [{ url: ogImage, width: 1200, height: 630, alt: SITE.name }],
  },
  twitter: {
    card: 'summary_large_image',
    title,
    description: SITE.description,
    images: [ogImage],
  },
  robots: { index: true, follow: true },
  icons: {
  icon: '/logo/logo-icon.png',
  shortcut: '/logo/logo-icon.png',
  apple: '/logo/logo-icon.png',
},
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0B2A5B',
};

// Structured data so Google can show the business details properly.
const a = SITE.contact.address;
const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'RealEstateAgent',
  name: SITE.name,
  url: base,
  logo: `${base}${SITE.logo.default}`,
  image: `${base}${ogImage}`,
  description: SITE.description,
  foundingDate: String(SITE.founded),
  telephone: `+91${SITE.contact.phones[0]}`,
  email: SITE.contact.email,
  founder: {
    '@type': 'Person',
    name: SITE.ceo.name,
    jobTitle: SITE.ceo.title,
  },
  address: {
    '@type': 'PostalAddress',
    streetAddress: `${a.line1}, ${a.area}`,
    addressLocality: a.city,
    addressRegion: a.state,
    postalCode: a.pincode,
    addressCountry: 'IN',
  },
  areaServed: ['Tamil Nadu', 'Kerala', 'Karnataka', 'Telangana', 'Maharashtra'],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${sans.variable} ${display.variable}`}>
      <body>
        {children}
        <Toaster position="top-right" richColors closeButton />
        <script
          type="application/ld+json"
          // "<" is escaped so the JSON can never close the script tag early.
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
        />
      </body>
    </html>
  );
}