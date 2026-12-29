import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

/**
 * Server-only. Protects owner phone numbers (and the one-time password cookie).
 *   encrypt / decrypt  AES-256-GCM. The text is scrambled AND sealed, so a changed value is detected.
 *   hashPhone          a keyed fingerprint of a phone number. It cannot be turned back into the number,
 *                      but the same number always gives the same fingerprint, so the CEO can search by it.
 * The key is OWNER_DATA_ENCRYPTION_KEY: 32 random bytes written in base64.
 * Make one with:  openssl rand -base64 32
 * IMPORTANT: if the key is lost or changed, every saved owner phone becomes unreadable. Back it up.
 */

const VERSION = 'v1';
let cachedKey: Buffer | null = null;

function getKey(): Buffer {
  if (cachedKey) return cachedKey;
  const key = Buffer.from((process.env.OWNER_DATA_ENCRYPTION_KEY ?? '').trim(), 'base64');
  if (key.length !== 32) {
    throw new Error('OWNER_DATA_ENCRYPTION_KEY must be 32 random bytes in base64. Generate one with: openssl rand -base64 32');
  }
  cachedKey = key;
  return key;
}

/** Output looks like v1.<iv>.<tag>.<scrambled text>. It only uses letters, digits, "-", "_" and ".", so it is safe in a cookie. */
export function encrypt(plain: string): string {
  const iv = randomBytes(12); // a new one for every value
  const cipher = createCipheriv('aes-256-gcm', getKey(), iv);
  const body = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64url'), tag.toString('base64url'), body.toString('base64url')].join('.');
}

/** Throws Error('DECRYPT_FAILED') for anything that is not a value this server made with the current key. */
export function decrypt(payload: string): string {
  const key = getKey(); // a missing key reports its own clear message
  const parts = String(payload ?? '').split('.');
  if (parts.length !== 4 || parts[0] !== VERSION) throw new Error('DECRYPT_FAILED');

  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const body = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || tag.length !== 16) throw new Error('bad format');

    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('DECRYPT_FAILED');
  }
}

/**
 * The fingerprint saved next to the encrypted phone (OwnerContact.ownerPhoneHash).
 * The Sold Out page searches with exactly this recipe: HMAC-SHA256 of "phone:" + the 10 digits, in hex.
 */
export function hashPhone(phone: string): string {
  const digits = String(phone ?? '').replace(/\D/g, '').slice(-10);
  return createHmac('sha256', getKey()).update(`phone:${digits}`).digest('hex');
}