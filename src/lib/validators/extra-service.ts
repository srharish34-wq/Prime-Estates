import { z } from 'zod';
import { CONTROL, clean, text, truthy } from '@/lib/validators/property';

/**
 * Rules for the ONE extra-service banner on the home page.
 * The banner opens the CEO's other website in a new tab, so the link must be a full https address.
 */

export const URL_MESSAGE = 'Enter the full website address starting with https:// (for example https://retrobeatscbe.com).';

/** Returns the cleaned address, or null when it is not a safe https address of another website. */
export function cleanUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' || !u.hostname.includes('.') || u.username || u.password) return null;
    return u.toString().slice(0, 500);
  } catch {
    return null;
  }
}

const TITLE = { min: 2, max: 60 };
const CONTENT = { min: 10, max: 300 };
const BUTTON = { min: 2, max: 30 };

const T = {
  titleMin: 'Please enter a title (at least 2 characters).',
  titleMax: 'The title is too long (maximum 60 characters).',
  contentMin: 'Please write a short description (at least 10 characters).',
  contentMax: 'The description is too long (maximum 300 characters).',
  buttonMin: 'Please enter the button text.',
  buttonMax: 'The button text is too long (maximum 30 characters).',
  urlLong: 'The address is too long.',
};

const flag = z.preprocess((v) => (v === undefined || v === null ? undefined : truthy(v)), z.boolean().optional());

/** Partial update: send only what you want to change. Each field that is sent must be valid. */
const optionalText = (min: number, max: number, minMsg: string, maxMsg: string) =>
  z.preprocess(
    (v) => (v === undefined || v === null ? undefined : typeof v === 'string' ? v.replace(CONTROL, '').trim() : ''),
    z.string().min(min, minMsg).max(max, maxMsg).optional(),
  );

export const extraServicePatchSchema = z.object({
  title: optionalText(TITLE.min, TITLE.max, T.titleMin, T.titleMax),
  content: optionalText(CONTENT.min, CONTENT.max, T.contentMin, T.contentMax),
  buttonText: optionalText(BUTTON.min, BUTTON.max, T.buttonMin, T.buttonMax),
  url: z.preprocess(
    (v) => (v === undefined || v === null ? undefined : typeof v === 'string' ? v.trim() : ''),
    z
      .string()
      .max(500, T.urlLong)
      .refine((v) => cleanUrl(v) !== null, URL_MESSAGE)
      .transform((v) => cleanUrl(v) as string) // the cleaned address
      .optional(),
  ),
  isActive: flag,
  removeImage: flag,
});

/** The full form on the CEO page: everything required, checkboxes become true or false. */
export const extraServiceFormSchema = z.object({
  title: text(TITLE.min, TITLE.max, T.titleMin, T.titleMax),
  content: text(CONTENT.min, CONTENT.max, T.contentMin, T.contentMax),
  buttonText: text(BUTTON.min, BUTTON.max, T.buttonMin, T.buttonMax),
  url: z.preprocess(
    clean,
    z
      .string()
      .max(500, T.urlLong)
      .refine((v) => cleanUrl(v) !== null, URL_MESSAGE)
      .transform((v) => cleanUrl(v) as string),
  ),
  isActive: z.preprocess(truthy, z.boolean()),
  removeImage: z.preprocess(truthy, z.boolean()),
});

export type ExtraServicePatchInput = z.output<typeof extraServicePatchSchema>;
export type ExtraServiceFormInput = z.output<typeof extraServiceFormSchema>;