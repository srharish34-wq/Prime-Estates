'use client';

import { signOut } from 'next-auth/react';

export default function SignOutButton({ label = 'Log out' }: { label?: string }) {
  return (
    <button type="button" onClick={() => signOut({ callbackUrl: '/login' })} className="btn-primary">
      {label}
    </button>
  );
}