import { z } from 'zod';
import { PROPERTY_ID_REGEX } from '@/lib/constants';
import { optionalEmailField, phoneField, text, upper } from '@/lib/validators/property';

/* ================== enquiries (Contact page form and the property page form) ================== */

export const INTERESTS = ['BUY', 'SELL', 'JOINT_VENTURE', 'OTHER_SERVICE', 'OTHER'] as const;

/**
 * Contact page:  { name, phone, email, interest, message }
 * Property page: { propertyId, name, phone, email, message }   (the message may be empty there)
 */
export const enquirySchema = z
  .object({
    name: text(2, 80, 'Please enter your name.', 'The name is too long.'),
    phone: phoneField,
    email: optionalEmailField,
    interest: z.preprocess((v) => (typeof v === 'string' ? v.toUpperCase() : 'OTHER'), z.enum(INTERESTS).catch('OTHER')),
    message: text(0, 1200, '', 'The message is too long (maximum 1200 characters).'),
    propertyId: z.preprocess(upper, z.string().max(20)),
  })
  .superRefine((d, ctx) => {
    if (d.propertyId && !PROPERTY_ID_REGEX.test(d.propertyId)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['propertyId'], message: 'That property link is not valid.' });
    }
    if (!d.propertyId && d.message.length < 5) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['message'], message: 'Please write a short message.' });
    }
  });

export type EnquiryInput = z.output<typeof enquirySchema>;

/* ================== joint venture proposals ================== */

export const JV_PROPOSALS = ['LANDOWNER', 'DEVELOPER', 'COMMERCIAL_INDUSTRIAL', 'OTHER'] as const;
export const JV_UNITS = ['ACRE', 'CENT', 'GROUND', 'SQFT'] as const;

export const jvLeadSchema = z.object({
  name: text(2, 80, 'Please enter your name.', 'The name is too long.'),
  company: text(0, 100, '', 'The company name is too long.'),
  phone: phoneField,
  email: optionalEmailField,
  state: text(1, 60, 'Please select a state.', 'The state name is too long.'),
  district: text(1, 60, 'Please select a district.', 'The district name is too long.'),
  city: text(0, 80, '', 'The city name is too long.'),
  landSize: z.preprocess(
    (v) => (v === null || v === undefined || v === '' ? null : typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN),
    z
      .number({ invalid_type_error: 'Enter a number greater than zero.' })
      .finite('Enter a number greater than zero.')
      .gt(0, 'Enter a number greater than zero.')
      .max(10_000_000, 'That number is too large.')
      .nullable(),
  ),
  landSizeUnit: z.preprocess(upper, z.enum(JV_UNITS).catch('ACRE')),
  proposalType: z.preprocess(upper, z.enum(JV_PROPOSALS).catch('OTHER')),
  message: text(10, 1500, 'Please tell us a little about your proposal (at least 10 characters).', 'The proposal is too long (maximum 1500 characters).'),
});

export type JvLeadInput = z.output<typeof jvLeadSchema>;

/* ================== reviews written by visitors ================== */

export const REVIEW_NOTES = ['Bought a property', 'Sold a property', 'Joint venture', 'Other service'];

// Reviews are a favourite place for spam adverts, so web links are not accepted.
const HAS_LINK = /https?:\/\/|www\./i;

export const reviewSchema = z.object({
  name: text(2, 60, 'Please enter your name.', 'The name is too long.').refine((v) => !HAS_LINK.test(v), 'Please do not put a web link in the name.'),
  location: text(0, 60, '', 'The city name is too long.').refine((v) => !HAS_LINK.test(v), 'Please do not put a web link here.'),
  rating: z.preprocess(
    (v) => (typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN),
    z
      .number({ invalid_type_error: 'Please choose a star rating.' })
      .int('Please choose a star rating.')
      .min(1, 'Please choose a star rating.')
      .max(5, 'Please choose a star rating.'),
  ),
  text: text(20, 600, 'Please write at least 20 characters.', 'The review is too long (maximum 600 characters).').refine(
    (v) => !HAS_LINK.test(v),
    'Please do not include web links in your review.',
  ),
  note: z.preprocess((v) => (typeof v === 'string' && REVIEW_NOTES.includes(v.trim()) ? v.trim() : ''), z.string()),
});

export type ReviewInput = z.output<typeof reviewSchema>;