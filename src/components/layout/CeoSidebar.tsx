'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import {
  Ban, Building2, ClipboardCheck, ExternalLink, FolderSearch, HandCoins, Images, Inbox, LayoutDashboard, LogOut, Menu,
  MessageSquareQuote, Settings, Sparkles, Users, X, type LucideIcon,
} from 'lucide-react';

interface Props {
  user: { name: string; email: string };
  /** Counts shown as small red numbers next to the menu items. */
  pending: { approvals: number; saleRequests: number; leads: number };
}

type BadgeKey = keyof Props['pending'];

interface Item {
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: BadgeKey;
}

const GROUPS: { title: string; items: Item[] }[] = [
  { title: 'Overview', items: [{ href: '/ceo', label: 'Dashboard', icon: LayoutDashboard }] },
  {
    title: 'Properties',
    items: [
      { href: '/ceo/approvals', label: 'Property Approvals', icon: ClipboardCheck, badge: 'approvals' },
      { href: '/ceo/sale-requests', label: 'Sale Requests', icon: HandCoins, badge: 'saleRequests' },
      { href: '/ceo/properties', label: 'All Properties', icon: FolderSearch },
      { href: '/ceo/sold-out', label: 'Mark Sold Out', icon: Ban },
    ],
  },
  {
    title: 'People',
    items: [
      { href: '/ceo/staff', label: 'Workers / Staff', icon: Users },
      { href: '/ceo/leads', label: 'Enquiries & JV Leads', icon: Inbox, badge: 'leads' },
    ],
  },
  {
    title: 'Website',
    items: [
      { href: '/ceo/banners', label: 'Homepage Banners', icon: Images },
      { href: '/ceo/extra-service', label: 'Extra Service', icon: Sparkles },
      { href: '/ceo/reviews-content', label: 'Reviews & Content', icon: MessageSquareQuote },
    ],
  },
  { title: 'System', items: [{ href: '/ceo/settings', label: 'Reports & Settings', icon: Settings }] },
];

export default function CeoSidebar({ user, pending }: Props) {
  const pathname = usePathname() ?? '';
  const [open, setOpen] = useState(false);

  const isActive = (href: string) => (href === '/ceo' ? pathname === '/ceo' : pathname === href || pathname.startsWith(`${href}/`));
  const anyPending = pending.approvals + pending.saleRequests + pending.leads > 0;

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // While the menu is open on a phone: Escape closes it and the page behind it does not scroll.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <>
      {/* Mobile top bar */}
      <div className="sticky top-0 z-30 flex items-center justify-between bg-navy-950 px-4 py-3 text-white lg:hidden">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gold-gradient">
            <Building2 className="h-4 w-4 text-navy-950" aria-hidden="true" />
          </span>
          <span className="font-display text-base">CEO Admin</span>
        </div>
        <button type="button" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} className="relative rounded-lg p-2 hover:bg-white/10">
          <Menu className="h-6 w-6" aria-hidden="true" />
          {anyPending ? <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-coral-500" aria-hidden="true" /> : null}
        </button>
      </div>

      {open ? <div className="fixed inset-0 z-40 bg-navy-950/60 lg:hidden" onClick={() => setOpen(false)} aria-hidden="true" /> : null}

      <aside
        aria-label="CEO navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-72 flex-col bg-navy-950 text-white transition-transform duration-300 lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:shrink-0 lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-5 py-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gold-gradient">
              <Building2 className="h-5 w-5 text-navy-950" aria-hidden="true" />
            </span>
            <div>
              <p className="font-display text-lg leading-tight text-white">Prime Estates</p>
              <p className="text-[11px] font-semibold uppercase tracking-widest text-gold-400">CEO Admin</p>
            </div>
          </div>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="rounded-lg p-1.5 hover:bg-white/10 lg:hidden">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="CEO sections">
          {GROUPS.map((group) => (
            <div key={group.title} className="mt-5 first:mt-0">
              <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-white/40">{group.title}</p>
              <div className="space-y-1">
                {group.items.map(({ href, label, icon: Icon, badge }) => {
                  const active = isActive(href);
                  const count = badge ? pending[badge] : 0;
                  return (
                    <Link
                      key={href}
                      href={href}
                      aria-current={active ? 'page' : undefined}
                      className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                        active ? 'bg-gold-gradient text-navy-950 shadow-card' : 'text-white/75 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                      <span className="flex-1">{label}</span>
                      {count > 0 ? (
                        <span className="rounded-full bg-coral-500 px-2 py-0.5 text-[10px] font-bold text-white">
                          <span className="sr-only">{count} waiting: </span>
                          {count > 99 ? '99+' : count}
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}

          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-5 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-white/75 transition hover:bg-white/10 hover:text-white"
          >
            <ExternalLink className="h-[18px] w-[18px]" aria-hidden="true" /> View website
          </a>
        </nav>

        <div className="border-t border-white/10 p-4">
          <div className="flex items-center gap-3 rounded-xl bg-white/5 p-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold-gradient font-display text-lg text-navy-950">
              {user.name.charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">{user.name}</p>
              <p className="truncate text-xs text-white/60">{user.email || 'CEO'}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => signOut({ callbackUrl: '/login' })}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-white/20 px-3 py-2.5 text-sm font-semibold text-white/85 transition hover:bg-white hover:text-navy-950"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" /> Log out
          </button>
        </div>
      </aside>
    </>
  );
}