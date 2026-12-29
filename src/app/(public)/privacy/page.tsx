import type { Metadata } from 'next';
import Link from 'next/link';
import { SITE, fullAddress } from '@/lib/site-config';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: `How ${SITE.name} collects, uses and protects your information.`,
  alternates: { canonical: '/privacy' },
};

const UPDATED = 'December 2026';

const SECTIONS: { title: string; body: string[] }[] = [
  {
    title: 'Who we are',
    body: [`${SITE.name} is a property company at ${fullAddress()}. You can reach us at ${SITE.contact.email}.`],
  },
  {
    title: 'Information we collect',
    body: [
      'Enquiries and contact forms: your name, phone number, email address and message.',
      'Sell Your Property and Joint Venture forms: your contact details, property or project details and photos.',
      'Accounts: your name, mobile number and email address. Passwords are stored in a secure, scrambled form that our team cannot read.',
      'Reviews: the name, city and review text you choose to submit.',
    ],
  },
  {
    title: 'How we use your information',
    body: [
      'To reply to your enquiry, arrange site visits and contact you about your property or proposal.',
      'To verify property details before a listing is published.',
      'To keep our website secure and prevent misuse.',
    ],
  },
  {
    title: 'Property owner privacy',
    body: [
      'The name and phone number of a property owner are never shown on this website. They can be seen only by authorised members of our management team. Buyers contact Prime Estates, not the owner.',
    ],
  },
  {
    title: 'Cookies',
    body: [
      'We use only the essential cookies needed to keep you signed in. If we add analytics or advertising tools in future, we will update this page.',
    ],
  },
  {
    title: 'Storage and security',
    body: [
      'Your information is stored with trusted cloud service providers and sent over encrypted connections. Access inside our company is limited by role.',
    ],
  },
  {
    title: 'Sharing',
    body: [
      'We do not sell your information. We share it only with service providers who help us run the website (for example hosting and email), or when the law requires it.',
    ],
  },
  {
    title: 'Your choices',
    body: [
      `You can ask us to correct or delete your information, or to remove a listing or review, by contacting us at ${SITE.contact.email} or on ${SITE.contact.phones[0]}.`,
    ],
  },
];

export default function PrivacyPage() {
  return (
    <>
      <section className="bg-navy-gradient py-14 text-white">
        <div className="container">
          <h1 className="font-display text-4xl !text-white">Privacy Policy</h1>
          <p className="mt-2 text-sm text-white/70">Last updated: {UPDATED}</p>
        </div>
      </section>

      <section className="section">
        <div className="container max-w-3xl">
          <div className="space-y-10">
            {SECTIONS.map((s, i) => (
              <div key={s.title}>
                <h2 className="font-display text-xl">
                  {i + 1}. {s.title}
                </h2>
                <div className="mt-3 space-y-3 text-sm leading-relaxed text-slate-600">
                  {s.body.map((p) => (
                    <p key={p}>{p}</p>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <p className="mt-12 text-sm text-slate-600">
            Questions? <Link href="/contact" className="font-semibold text-navy-800 underline-offset-4 hover:underline">Contact us</Link>.
          </p>
        </div>
      </section>
    </>
  );
}