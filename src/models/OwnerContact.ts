import { Schema, model, models, type Model } from 'mongoose';

/**
 * The owner's (or the selling customer's) real name, phone and email. This is the most private data in the system.
 *  - One record per property, kept apart from Property so that no worker page or public page can ever load it by accident.
 *  - The phone is stored ENCRYPTED (AES-256-GCM, lib/crypto.ts). It is never saved as plain text.
 *  - ownerPhoneHash is a keyed fingerprint of the phone number (lib/crypto.ts hashPhone). It lets the CEO search by phone
 *    and lets the sale form spot a double click, without the number itself being stored in a searchable form.
 *  - Every private field is `select: false`: a normal query returns NONE of them. Code must ask for them by name,
 *    for example .select('ownerName ownerPhoneEnc ownerEmail'). Only the CEO's pages and routes do that.
 *  - Nothing here is required, because a worker's draft may hold only a name, or only a phone.
 */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ENCRYPTED = /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/; // the shape lib/crypto.ts makes
const HASH = /^[a-f0-9]{64}$/;

const ownerContactSchema = new Schema(
  {
    /** The property this belongs to. */
    property: { type: Schema.Types.ObjectId, ref: 'Property', required: [true, 'Property is required.'] },

    ownerName: { type: String, default: '', trim: true, maxlength: [80, 'Name is too long.'], select: false },

    /** The phone, encrypted. Read it back with decrypt() from lib/crypto.ts. */
    ownerPhoneEnc: {
      type: String,
      default: '',
      select: false,
      validate: { validator: (v: string) => v === '' || ENCRYPTED.test(v), message: 'The phone must be stored encrypted.' },
    },

    /** The searchable fingerprint of the phone: 64 hex characters, or empty when no phone is saved. */
    ownerPhoneHash: {
      type: String,
      default: '',
      select: false,
      validate: { validator: (v: string) => v === '' || HASH.test(v), message: 'Invalid phone fingerprint.' },
    },

    ownerEmail: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
      maxlength: [120, 'Email is too long.'],
      select: false,
      validate: { validator: (v: string) => v === '' || EMAIL.test(v), message: 'Enter a valid email address.' },
    },
  },
  { timestamps: true },
);

// One owner record per property.
ownerContactSchema.index({ property: 1 }, { unique: true });
// "Which properties belong to this phone?" (Sold Out search) and "was this exact request just sent?" (double click guard)
ownerContactSchema.index({ ownerPhoneHash: 1, createdAt: -1 });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const OwnerContact: Model<any> = (models.OwnerContact as Model<any> | undefined) ?? model('OwnerContact', ownerContactSchema);

export default OwnerContact;