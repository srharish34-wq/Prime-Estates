import { Schema, model, models, type Model } from 'mongoose';

/**
 * What the CEO edits in "Reviews & Content": the logo, phone numbers, WhatsApp, email and business hours.
 * There is only ever one record (`key` is unique, see ExtraService.ts for the reason).
 *
 * Empty means "not set". lib/images.ts getSiteSettings() then falls back to the values in lib/site-config.ts,
 * so a half-filled record (for example only a logo) can never blank the phone numbers on the website.
 */

const MOBILE = /^[6-9]\d{9}$/;
const WHATSAPP = /^91[6-9]\d{9}$/; // with the country code, for example 919791455877
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const siteSettingsSchema = new Schema(
  {
    key: { type: String, default: 'site', immutable: true },

    /** An uploaded logo (https address). Empty = use the default logo file. */
    logoUrl: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
      validate: { validator: (v: string) => v === '' || /^https:\/\/[^\s]+$/.test(v), message: 'The logo address must start with https://' },
    },
    /** Where the logo file sits in the public bucket, so it can be deleted when it is replaced. */
    logoPath: { type: String, default: '', trim: true, maxlength: 200 },

    /** One or two 10-digit mobile numbers. */
    phones: {
      type: [String],
      default: [],
      validate: [
        { validator: (v: string[]) => v.length <= 2, message: 'You can save at most two phone numbers.' },
        { validator: (v: string[]) => v.every((p) => MOBILE.test(p)), message: 'Phone numbers must be valid 10-digit mobile numbers.' },
      ],
    },
    whatsapp: {
      type: String,
      default: '',
      trim: true,
      validate: { validator: (v: string) => v === '' || WHATSAPP.test(v), message: 'The WhatsApp number must be 91 followed by 10 digits.' },
    },
    email: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
      maxlength: 120,
      validate: { validator: (v: string) => v === '' || EMAIL.test(v), message: 'Enter a valid email address.' },
    },
    hours: { type: String, default: '', trim: true, maxlength: [100, 'Business hours are too long.'] },
  },
  { timestamps: true },
);

siteSettingsSchema.index({ key: 1 }, { unique: true });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const SiteSettings: Model<any> = (models.SiteSettings as Model<any> | undefined) ?? model('SiteSettings', siteSettingsSchema);

export default SiteSettings;