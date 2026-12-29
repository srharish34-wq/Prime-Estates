export type FieldErrors = Record<string, string>;

/** "+91 98765 43210" -> "9876543210" */
export const cleanPhone = (v: string) => v.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
export const isIndianMobile = (v: string) => /^[6-9]\d{9}$/.test(cleanPhone(v));
export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());

export interface ApiResult<T = unknown> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  fieldErrors?: FieldErrors;
}

function friendly(status: number): string {
  if (status === 429) return 'Too many requests. Please wait a few minutes and try again.';
  if (status === 400 || status === 422) return 'Please check the details and try again.';
  return 'Something went wrong. Please try again.';
}

/** POST JSON and always return a clean result (never throws). */
export async function postJson<T = unknown>(url: string, body: unknown): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    let json: any = null;
    try {
      json = await res.json();
    } catch {
      /* empty body */
    }
    if (res.ok) return { ok: true, status: res.status, data: json as T };
    return {
      ok: false,
      status: res.status,
      error: typeof json?.error === 'string' ? json.error : friendly(res.status),
      fieldErrors: json?.fieldErrors && typeof json.fieldErrors === 'object' ? json.fieldErrors : undefined,
    };
  } catch {
    return { ok: false, status: 0, error: 'Network problem. Please check your internet connection and try again.' };
  }
}

/** Moves the cursor to the first invalid field. Field ids must be `${prefix}-${key}`. */
export function focusFirstError(errors: FieldErrors, prefix: string) {
  const key = Object.keys(errors)[0];
  if (!key || typeof document === 'undefined') return;
  const el = document.getElementById(`${prefix}-${key}`);
  el?.focus();
  el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
}

/** Only allows safe, same-site paths after login (blocks open-redirect attacks). */
export function safeCallbackUrl(raw?: string | null): string | null {
  if (!raw) return null;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return null;
  if (raw === '/login' || raw.startsWith('/login?') || raw.startsWith('/api/')) return null;
  return raw;
}

/** Where to send someone after login. Customers can never land inside a staff portal. */
export function destinationFor(role: string | undefined, callback: string | null): string {
  const inside = (p: string, base: string) =>
    p === base || p.startsWith(`${base}/`) || p.startsWith(`${base}?`);
  const portal = role === 'CEO' ? '/ceo' : role === 'WORKER' ? '/worker' : '/';

  if (!callback) return portal;
  if (role === 'CEO') return inside(callback, '/ceo') ? callback : portal;
  if (role === 'WORKER') return inside(callback, '/worker') ? callback : portal;
  return inside(callback, '/ceo') || inside(callback, '/worker') ? '/' : callback;
}