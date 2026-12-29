import { Schema, model, models, type Model } from 'mongoose';

/**
 * A message from a visitor: the Contact page form, or the enquiry form on a property page.
 * (Joint venture proposals are in JvLead, and sale requests are Property records.)
 * Only the CEO reads these. They contain a visitor's phone number, so they are never shown on the website.
 */

export const ENQUIRY_SOURCES = ['CONTACT', 'PROPERTY'] as const;
export const ENQUIRY_INTERESTS = ['BUY', 'SELL', 'JOINT_VENTURE', 'OTHER_SERVICE', 'OTHER'] as const;
export const LEAD_STATUSES = ['NEW', 'CONTACTED', 'CLOSED'] as const;

const MOBILE = /^[6-9]\d{9}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const enquirySchema = new Schema(
  {
    /** CONTACT = the Contact page. PROPERTY = the form on a property page. */
    source: { type: String, enum: [...ENQUIRY_SOURCES], default: 'CONTACT' },
    name: { type: String, required: [true, 'Name is required.'], trim: true, minlength: 2, maxlength: [80, 'Name is too long.'] },
    /** Ten digits. The routes tidy phone numbers before saving. */
    phone: {
      type: String,
      required: [true, 'Phone is required.'],
      trim: true,
      validate: { validator: (v: string) => MOBILE.test(v), message: 'Enter a valid 10-digit mobile number.' },
    },
    email: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
      maxlength: 120,
      validate: { validator: (v: string) => v === '' || EMAIL.test(v), message: 'Enter a valid email address.' },
    },
    interest: { type: String, enum: [...ENQUIRY_INTERESTS], default: 'OTHER' },
    message: { type: String, default: '', trim: true, maxlength: [1200, 'Message is too long.'] },

    /** Property enquiries only. The title is copied from the database when the enquiry is saved. */
    propertyId: { type: String, default: '', trim: true, uppercase: true, maxlength: 20 },
    propertyTitle: { type: String, default: '', trim: true, maxlength: 120 },

    // The CEO's handling of it
    status: { type: String, enum: [...LEAD_STATUSES], default: 'NEW' },
    assignedTo: { type: String, default: '', trim: true, maxlength: 60 },
    notes: { type: String, default: '', trim: true, maxlength: 1000 },
  },
  { timestamps: true },
);

// The CEO list (newest first, filtered by status) and the "new enquiries" counters
enquirySchema.index({ status: 1, createdAt: -1 });
enquirySchema.index({ createdAt: -1 });
// The double-click guard: "did this phone just send the same thing?"
enquirySchema.index({ phone: 1, createdAt: -1 });
// "Enquiries about this property"
enquirySchema.index({ propertyId: 1, createdAt: -1 });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Enquiry: Model<any> = (models.Enquiry as Model<any> | undefined) ?? model('Enquiry', enquirySchema);

export default Enquiry;