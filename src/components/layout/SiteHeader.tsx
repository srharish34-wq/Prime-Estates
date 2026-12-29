'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { getSession, signOut } from 'next-auth/react';
import { LogOut, Mail, MapPin, Menu, MessageCircle, Phone, X } from 'lucide-react';
import SiteLogo from '@/components/layout/SiteLogo';
import { cn } from '@/components/ui/button';
import { formatPhone } from '@/lib/format';
import { SITE } from '@/lib/site-config';

interface ContactInfo {
  phones: string[];
  whatsapp: string;
  email: string;
  hours: string;
}

interface Props {
  logoUrl: string;
  /** Optional. The saved contact details from the CEO panel. Without it, site-config.ts values are shown. */
  contact?: ContactInfo;
}

type Role = 'CUSTOMER' | 'WORKER' | 'CEO';
/** undefined = still checking, null = not logged in */
type Account = { name: string; role: Role } | null | undefined;

const NAV = [
  { href: '/', label: 'Home' },
  { href: '/buy', label: 'Buy Properties' },
  { href: '/sell', label: 'Sell Property' },
  { href: '/joint-venture', label: 'Joint Venture' },
  { href: '/about', label: 'About Us' },
  { href: '/reviews', label: 'Reviews' },
  { href: '/contact', label: 'Contact Us' },
];

function isActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  // A property page belongs to "Buy Properties".
  if (href === '/buy') return pathname === '/buy' || pathname.startsWith('/buy/') || pathname.startsWith('/property/');
  return pathname === href || pathname.startsWith(`${href}/`);
}

function AuthArea({ account, stacked = false, onNavigate }: { account: Account; stacked?: boolean; onNavigate?: () => void }) {
  // Keeps the space reserved while the login check runs, so the header does not jump.
  if (account === undefined) return <span className={stacked ? 'block h-24' : 'inline-block h-9 w-36'} aria-hidden="true" />;

  if (account === null) {
    return stacked ? (
      <div className="grid grid-cols-2 gap-3">
        <Link href="/login" onClick={onNavigate} className="btn-outline">
          Log in
        </Link>
        <Link href="/signup" onClick={onNavigate} className="btn-gold">
          Sign up
        </Link>
      </div>
    ) : (
      <Link href="/login" className="btn-gold btn-sm">
        Login / Sign Up
      </Link>
    );
  }

  const portal =
    account.role === 'CEO'
      ? { href: '/ceo', label: 'CEO Panel' }
      : account.role === 'WORKER'
        ? { href: '/worker', label: 'Worker Portal' }
        : null;
  const first = account.name.trim().split(' ')[0] || 'Account';

  return (
    <div className={stacked ? 'space-y-3' : 'flex items-center gap-2'}>
      {portal ? (
        <Link href={portal.href} onClick={onNavigate} className={cn('btn-gold', stacked ? 'w-full' : 'btn-sm')}>
          {portal.label}
        </Link>
      ) : (
        <p className={cn('flex items-center gap-2 text-sm font-semibold text-navy-900', stacked ? '' : 'hidden xl:flex')}>
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-navy-gradient font-display text-sm text-gold-300">
            {first.charAt(0).toUpperCase()}
          </span>
          <span className="max-w-[110px] truncate">{first}</span>
        </p>
      )}
      <button
        type="button"
        onClick={() => signOut({ callbackUrl: '/' })}
        className={cn('btn-outline', stacked ? 'w-full' : 'btn-sm')}
      >
        <LogOut className="h-4 w-4" aria-hidden="true" /> Log out
      </button>
    </div>
  );
}

export default function SiteHeader({ logoUrl, contact }: Props) {
  const pathname = usePathname() ?? '';
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [account, setAccount] = useState<Account>(undefined);
  const closeRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);

  const c: ContactInfo = contact ?? {
    phones: [...SITE.contact.phones],
    whatsapp: SITE.contact.whatsapp,
    email: SITE.contact.email,
    hours: SITE.contact.hours,
  };
  const phones = c.phones.length ? c.phones : [...SITE.contact.phones];
  const phone = phones[0];
  const email = c.email || SITE.contact.email;
  const whatsapp = (c.whatsapp || SITE.contact.whatsapp).replace(/\D/g, '');

  // Is anyone logged in? (Works without any provider, using the normal session address.)
  useEffect(() => {
    let live = true;
    getSession()
      .then((s) => {
        if (live) setAccount(s?.user ? { name: s.user.name ?? 'Account', role: s.user.role } : null);
      })
      .catch(() => {
        if (live) setAccount(null);
      });
    return () => {
      live = false;
    };
  }, []);

  // Shadow, and the contact strip folds away, once the visitor scrolls.
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Moving to another page closes the menu.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // While the menu is open: Escape closes it and the page behind it does not scroll.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function closeMenu() {
    setOpen(false);
    menuRef.current?.focus();
  }

  return (
    <>
      <header
        className={cn(
          'sticky top-0 z-40 w-full border-b border-navy-100/70 bg-white/90 backdrop-blur-md transition-shadow duration-300',
          scrolled && 'shadow-premium',
        )}
      >
        {/* Contact strip (large screens only) */}
        <div
          className={cn(
            'hidden overflow-hidden bg-navy-950 text-white/80 transition-all duration-300 lg:block',
            scrolled ? 'max-h-0' : 'max-h-10',
          )}
        >
          <div className="container flex h-9 items-center justify-between text-xs">
            <div className="flex items-center gap-6">
              <a href={`tel:+91${phone}`} className="inline-flex items-center gap-1.5 transition hover:text-gold-300">
                <Phone className="h-3.5 w-3.5 text-gold-400" aria-hidden="true" /> {phones.slice(0, 2).map(formatPhone).join(' / ')}
              </a>
              <a href={`mailto:${email}`} className="inline-flex items-center gap-1.5 transition hover:text-gold-300">
                <Mail className="h-3.5 w-3.5 text-gold-400" aria-hidden="true" /> {email}
              </a>
            </div>
            <p className="flex items-center gap-1.5 text-gold-300">
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tamil Nadu | Kerala | Karnataka | Telangana | Maharashtra</span>
            </p>
          </div>
        </div>

        {/* Main bar */}
        <div className="container flex h-16 items-center justify-between gap-4 lg:h-[72px]">
          <div className="flex items-center gap-3 shrink-0">
  <SiteLogo logoUrl={logoUrl} priority />

  <div className="flex flex-col leading-tight">
    <span className="font-display text-lg font-bold tracking-wide text-navy-900">
      PRIME
    </span>
    <span className="text-sm font-semibold tracking-[0.25em] text-gold-500">
      ESTATES
    </span>
  </div>
</div>

          <nav aria-label="Main" className="hidden items-center gap-0.5 lg:flex">
            {NAV.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative rounded-lg px-2.5 py-2 text-[13px] font-semibold transition xl:px-3 xl:text-sm',
                    active ? 'text-navy-900' : 'text-slate-600 hover:text-navy-900',
                  )}
                >
                  {item.label}
                  {active ? <span className="absolute inset-x-2.5 -bottom-0.5 h-0.5 rounded-full bg-gold-gradient xl:inset-x-3" aria-hidden="true" /> : null}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <div className="hidden lg:block">
              <AuthArea account={account} />
            </div>
            <button
              ref={menuRef}
              type="button"
              onClick={() => setOpen(true)}
              aria-label="Open menu"
              aria-expanded={open}
              aria-controls="mobile-menu"
              className="rounded-xl p-2.5 text-navy-900 transition hover:bg-navy-50 lg:hidden"
            >
              <Menu className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile menu. It sits outside <header> on purpose: the blur effect above would otherwise trap it inside the header. */}
      {open ? (
        <>
          <div
            className="fixed inset-0 z-50 bg-navy-950/60 backdrop-blur-sm animate-in fade-in-0 lg:hidden"
            onClick={closeMenu}
            aria-hidden="true"
          />
          <div
            id="mobile-menu"
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            className="fixed inset-y-0 right-0 z-50 flex w-[min(88vw,22rem)] flex-col bg-white shadow-premium duration-300 animate-in slide-in-from-right lg:hidden"
          >
            <div className="flex items-center justify-between border-b border-navy-100 px-5 py-4">
              <SiteLogo logoUrl={logoUrl} />
              <button
                ref={closeRef}
                type="button"
                onClick={closeMenu}
                aria-label="Close menu"
                className="rounded-xl p-2 text-navy-900 transition hover:bg-navy-50"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <nav aria-label="Mobile" className="flex-1 overflow-y-auto px-3 py-4">
              {NAV.map((item) => {
                const active = isActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setOpen(false)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex items-center rounded-xl px-4 py-3 text-base font-semibold transition',
                      active ? 'bg-navy-50 text-navy-900' : 'text-slate-700 hover:bg-mist',
                    )}
                  >
                    {item.label}
                    {active ? <span className="ml-auto h-2 w-2 rounded-full bg-gold-500" aria-hidden="true" /> : null}
                  </Link>
                );
              })}
            </nav>

            <div className="space-y-4 border-t border-navy-100 px-5 py-5">
              <div className="grid grid-cols-2 gap-3">
                <a href={`tel:+91${phone}`} className="btn-outline btn-sm">
                  <Phone className="h-4 w-4" aria-hidden="true" /> Call us
                </a>
                <a
                  href={`https://wa.me/${whatsapp}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-sm bg-[#25D366] text-white hover:brightness-95"
                >
                  <MessageCircle className="h-4 w-4" aria-hidden="true" /> WhatsApp
                </a>
              </div>
              <AuthArea account={account} stacked onNavigate={() => setOpen(false)} />
            </div>
          </div>
        </>
      ) : null}
    </>
  );
}