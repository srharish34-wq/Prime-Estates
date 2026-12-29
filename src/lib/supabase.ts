import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const PRIVATE_BUCKET = process.env.SUPABASE_PRIVATE_BUCKET || 'property-private';
export const PUBLIC_BUCKET = process.env.SUPABASE_PUBLIC_BUCKET || 'public-media';

let client: SupabaseClient | null = null;

/** Server-only. Uses the service role key, so never import this file in a client component. */
export function getSupabase(): SupabaseClient {
  // The service key can do anything. If this ever runs in a browser, stop before it can leak.
  if (typeof window !== 'undefined') throw new Error('getSupabase() must only run on the server.');
  if (client) return client;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  }
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

/** Short-lived viewing links for private photos. Returns {} (not an error) if anything fails. */
export async function signedUrlsFor(paths: string[], expiresIn = 3600): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const unique = Array.from(new Set(paths.filter(Boolean)));
  if (unique.length === 0) return out;
  try {
    const { data, error } = await getSupabase().storage.from(PRIVATE_BUCKET).createSignedUrls(unique, expiresIn);
    if (error || !data) return out;
    for (const row of data) {
      if (row.path && row.signedUrl) out[row.path] = row.signedUrl;
    }
  } catch (err) {
    console.error('[supabase] could not sign image urls:', err);
  }
  return out;
}