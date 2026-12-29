import { Schema, model, models, type Model } from 'mongoose';

/**
 * Everyone who can log in: customers, workers and the CEO.
 *  - email and phone are each optional, but UNIQUE when present (login works with either).
 *  - passwordHash is never returned by a normal query (select: false). lib/auth.ts asks for it by name.
 *  - An empty email or phone is treated as "not set", so two accounts can both have no email.
 */

export const USER_ROLES = ['CUSTOMER', 'WORKER', 'CEO'] as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MOBILE = /^[6-9]\d{9}$/;

/** An empty string means "not set": the field is left out, so it never takes part in a unique index. */
const blankToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const userSchema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required.'],
      trim: true,
      minlength: [2, 'Name is too short.'],
      maxlength: [80, 'Name is too long.'],
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: [120, 'Email is too long.'],
      set: blankToUndefined,
      validate: { validator: (v: string) => EMAIL.test(v), message: 'Enter a valid email address.' },
    },
    /** Ten digits, no spaces and no +91. The routes tidy phone numbers before saving. */
    phone: {
      type: String,
      trim: true,
      set: blankToUndefined,
      validate: { validator: (v: string) => MOBILE.test(v), message: 'Enter a valid 10-digit mobile number.' },
    },
    passwordHash: { type: String, required: [true, 'Password hash is required.'], select: false },
    role: { type: String, enum: [...USER_ROLES], required: true, default: 'CUSTOMER' },
    /** Workers only, for example W-007. Made by the Counter named "worker". */
    workerId: { type: String, trim: true, uppercase: true, set: blankToUndefined },
    /** false = switched off by the CEO. The person is blocked on their very next click. */
    isActive: { type: Boolean, default: true },
    /** true = still using the temporary password the CEO handed over. */
    mustChangePassword: { type: Boolean, default: false },
  },
  { timestamps: true },
);

// Unique only when the field really holds text, so "no email" and "no phone" never clash.
userSchema.index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } });
userSchema.index({ phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } });
userSchema.index({ workerId: 1 }, { unique: true, partialFilterExpression: { workerId: { $type: 'string' } } });
userSchema.index({ role: 1, isActive: 1 });
userSchema.index({ role: 1, createdAt: -1 });

// Typed loosely on purpose: pages build their search filters as plain objects. See the notes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const User: Model<any> = (models.User as Model<any> | undefined) ?? model('User', userSchema);

export default User;