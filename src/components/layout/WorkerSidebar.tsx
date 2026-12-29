'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import {
  Bell, Building2, ExternalLink, FileEdit, FilePlus2, FolderOpen, LayoutDashboard, LogOut, Menu, UserRound, X,
  type LucideIcon,
} from 'lucide-react';

interface Props {
  user: { name: string; workerId: string };
  unread: number;
}

interface Item {
  href: string;
  label: string;
  icon: LucideIcon;
}

const ITEMS: Item[] = [
  { href: '/worker', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/worker/new-property', label: 'New Property', icon: FilePlus2 },
  { href: '/worker/drafts', label: 'Drafts', icon: FileEdit },
  { href: '/worker/my-uploads', label: 'My Uploads', icon: FolderOpen },
  { href: '/worker/notifications', label: 'Notifications', icon: Bell },
  { href: '/worker/profile', label: 'Profile', icon: UserRound },
];

export default function WorkerSidebar({ user, unread }: Props) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const isActive = (href: string) =>
    href === '/worker' ? pathname === '/worker' : pathname === href || pathname.startsWith(`${href}/`);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      {/* Mobile top bar */}
      <div className="sticky top-0 z-30 flex items-center justify-between bg-navy-950 px-4 py-3 text-white lg:hidden">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gold-gradient"><Building2 className="h-4 w-4 text-navy-950" /></span>
          <span className="font-display text-base">Worker Portal</span>
        </div>
        <button type="button" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} className="relative rounded-lg p-2 hover:bg-white/10">
          <Menu className="h-6 w-6" />
          {unread > 0 ? <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-coral-500" /> : null}
        </button>
      </div>

      {open ? <div className="fixed inset-0 z-40 bg-navy-950/60 lg:hidden" onClick={() => setOpen(false)} aria-hidden="true" /> : null}

      <aside
        aria-label="Worker navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-72 flex-col bg-navy-950 text-white transition-transform duration-300 lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:shrink-0 lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="flex items-center justify-between px-5 py-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gold-gradient"><Building2 className="h-5 w-5 text-navy-950" /></span>
            <div>
              <p className="font-display text-lg leading-tight text-white">Prime Estates</p>
              <p className="text-[11px] font-semibold uppercase tracking-widest text-teal-400">Worker Portal</p>
            </div>
          </div>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="rounded-lg p-1.5 hover:bg-white/10 lg:hidden"><X className="h-5 w-5" /></button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3">
          {ITEMS.map(({ href, label, icon: Icon }) => {
            const active = isActive(href);
            return (
              <Link key={href} href={href} aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${active ? 'bg-teal-500 text-white shadow-card' : 'text-white/75 hover:bg-white/10 hover:text-white'}`}>
                <Icon className="h-[18px] w-[18px]" />
                <span className="flex-1">{label}</span>
                {href === '/worker/notifications' && unread > 0 ? (
                  <span className="rounded-full bg-coral-500 px-2 py-0.5 text-[10px] font-bold text-white">{unread > 99 ? '99+' : unread}</span>
                ) : null}
              </Link>
            );
          })}
          <a href="/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-white/75 transition hover:bg-white/10 hover:text-white">
            <ExternalLink className="h-[18px] w-[18px]" /> View website
          </a>
        </nav>

        <div className="border-t border-white/10 p-4">
          <div className="flex items-center gap-3 rounded-xl bg-white/5 p-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold-gradient font-display text-lg text-navy-950">{user.name.charAt(0).toUpperCase()}</span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">{user.name}</p>
              <p className="truncate text-xs text-white/60">{user.workerId || 'Worker'}</p>
            </div>
          </div>
          <button type="button" onClick={() => signOut({ callbackUrl: '/login' })} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-white/20 px-3 py-2.5 text-sm font-semibold text-white/85 transition hover:bg-white hover:text-navy-950">
            <LogOut className="h-4 w-4" /> Log out
          </button>
        </div>
      </aside>
    </>
  );
}