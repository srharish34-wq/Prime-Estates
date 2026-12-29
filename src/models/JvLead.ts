import { Schema, model, models, type Model } from 'mongoose';
import { JV_PROPOSALS, JV_UNITS } from '@/lib/validators/enquiry';
import { LEAD_STATUSES } from '@/models/Enquiry';

/**
 * A joint venture proposal from the Joint Venture page (a landowner, developer or business).
 * Only the CEO reads these. They contain a visitor's phone number, so they are never shown on the website.
 * `state` and `district` are saved with the official spelling from the location list (the route looks it up).
 */

const MOBILE = /^[6-9]\d{9}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const jvLeadSchema = new Schema(
  {
    name: { type: String, required: [true, 'Name is required.'], trim: true, minlength: 2, maxlength: [80, 'Name is too long.'] },
    company: { type: String, default: '', trim: true, maxlength: [100, 'Company name is too long.'] },
    /** Ten digits. The route tidies phone numbers before saving. */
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

    state: { type: String, required: [true, 'State is required.'], trim: true, maxlength: 60 },
    district: { type: String, required: [true, 'District is required.'], trim: true, maxlength: 60 },
    city: { type: String, default: '', trim: true, maxlength: 80 },

    /** How big the land or project is. Empty (null) when the visitor did not say. */
    landSize: {
      type: Number,
      default: null,
      validate: { validator: (v: number | null) => v === null || (Number.isFinite(v) && v > 0), message: 'Land size must be greater than zero.' },
    },
    landSizeUnit: { type: String, enum: [...JV_UNITS], default: 'ACRE' },
    proposalType: { type: String, enum: [...JV_PROPOSALS], default: 'OTHER' },
    message: { type: String, required: [true, 'Please describe the proposal.'], trim: true, maxlength: [1500, 'The proposal is too long.'] },

    // The CEO's handling of it
    status: { type: String, enum: [...LEAD_STATUSES], default: 'NEW' },
    assignedTo: { type: String, default: '', trim: true, maxlength: 60 },
    notes: { type: String, default: '', trim: true, maxlength: 1000 },
  },
  { timestamps: true },
);

// The CEO list (newest first, filtered by status) and the "new leads" counters
jvLeadSchema.index({ status: 1, createdAt: -1 });
jvLeadSchema.index({ createdAt: -1 });
// The double-click guard: "did this phone just send the same thing?"
jvLeadSchema.index({ phone: 1, createdAt: -1 });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const JvLead: Model<any> = (models.JvLead as Model<any> | undefined) ?? model('JvLead', jvLeadSchema);

export default JvLead;