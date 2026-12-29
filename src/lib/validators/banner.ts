import { z } from 'zod';
import { MAX_BANNERS } from '@/lib/constants';
import { CONTROL, OBJECT_ID, truthy } from '@/lib/validators/property';

/**
 * Rules for the home page slider (up to 25 slides). The image file itself is checked separately by
 * uploadPublicImage() (real file type and size), because a file is not part of a JSON body.
 */

export const LINK_MESSAGE = 'The link must start with / (a page on this site) or be a full https:// address.';
export const DEFAULT_BUTTON_TEXT = 'Learn more';

/**
 * '' means "no link", null means "not allowed". Allowed: a path on this site (/buy) or a full https address.
 * Anything else (javascript:, http://, //evil.com, spaces) is refused.
 */
export function cleanLink(raw: string): string | null {
  const v = raw.trim();
  if (!v) return '';
  if (v.startsWith('/') && !v.startsWith('//') && !/[\s\\]/.test(v)) return v.slice(0, 300);
  try {
    const u = new URL(v);
    if (u.protocol === 'https:' && u.hostname.includes('.') && !u.username && !u.password) return u.toString().slice(0, 500);
  } catch {
    /* not a valid address */
  }
  return null;
}

/** A link button needs a label. Call this on cleaned values before saving. */
export function withDefaultButton(link: string, buttonText: string): string {
  return link && !buttonText ? DEFAULT_BUTTON_TEXT : buttonText;
}

/** Optional text: left out stays undefined (meaning "do not change"), an empty string is kept as empty. */
const optText = (max: number, msg: string) =>
  z.preprocess(
    (v) => (v === undefined || v === null ? undefined : typeof v === 'string' ? v.replace(CONTROL, '').trim() : ''),
    z.string().max(max, msg).optional(),
  );

const linkField = z.preprocess(
  (v) => (v === undefined || v === null ? undefined : typeof v === 'string' ? v.trim() : ''),
  z
    .string()
    .max(500, 'The link is too long.')
    .refine((v) => cleanLink(v) !== null, LINK_MESSAGE)
    .transform((v) => cleanLink(v) ?? '') // the cleaned, normalised address
    .optional(),
);

/** The editable fields of one slide. Every field is optional, but each one that is sent must be valid. */
export const bannerFieldShape = {
  headline: optText(80, 'The headline is too long (maximum 80 characters).'),
  subheadline: optText(160, 'The small text is too long (maximum 160 characters).'),
  buttonText: optText(30, 'The button text is too long (maximum 30 characters).'),
  link: linkField,
  isActive: z.preprocess((v) => (v === undefined || v === null ? undefined : truthy(v)), z.boolean().optional()),
};

/** Adding a slide (the image arrives as a file next to these fields). */
export const bannerCreateSchema = z.object(bannerFieldShape);

const idField = z.string().regex(OBJECT_ID, 'That slide is not valid.');

/** Changing slides: one request, one action. */
export const bannerActionSchema = z
  .discriminatedUnion('action', [
    z.object({
      action: z.literal('reorder'),
      ids: z.array(idField).min(1, 'The list must contain every slide.').max(MAX_BANNERS, `There can be at most ${MAX_BANNERS} slides.`),
    }),
    z.object({
      action: z.literal('move'),
      id: idField,
      direction: z.enum(['up', 'down'], { errorMap: () => ({ message: 'direction must be "up" or "down".' }) }),
    }),
    z.object({
      action: z.literal('setActive'),
      id: idField,
      active: z.preprocess((v) => (v === undefined || v === null ? undefined : truthy(v)), z.boolean({ required_error: 'active must be true or false.' })),
    }),
    z.object({ action: z.literal('update'), id: idField, ...bannerFieldShape }),
  ])
  .superRefine((d, ctx) => {
    // The same slide listed twice would make another one disappear from the order.
    if (d.action === 'reorder' && new Set(d.ids).size !== d.ids.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ids'], message: 'Each slide can appear only once.' });
    }
  });

export type BannerCreateInput = z.output<typeof bannerCreateSchema>;
export type BannerAction = z.output<typeof bannerActionSchema>;