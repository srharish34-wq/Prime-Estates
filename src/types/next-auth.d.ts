import type { DefaultSession } from 'next-auth';

type Role = 'CUSTOMER' | 'WORKER' | 'CEO';

declare module 'next-auth' {
  interface Session {
    user: { id: string; role: Role; mustChangePassword: boolean } & DefaultSession['user'];
  }
  interface User {
    id: string;
    role: Role;
    mustChangePassword: boolean;
    isActive: boolean;
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id: string;
    role: Role;
    mustChangePassword: boolean;
    isActive: boolean;
  }
}