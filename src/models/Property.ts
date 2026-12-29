import { Schema, model, models, type Model } from 'mongoose';
import {
  AREA_UNIT_VALUES, CATEGORY_KEYS, LISTING_TYPES, MAX_FEATURES, MAX_IMAGES, PROPERTY_ID_REGEX, PROPERTY_STATUSES,
} from '@/lib/constants';

/**
 * One property: a worker's record, or a customer's sale request.
 *
 * PRIVACY: this record holds NO owner name and NO phone number. Those live in the separate OwnerContact
 * model, which only the CEO's owner route reads. Here there is only `ownerPhoneMasked` (for example ******4321)
 * and a yes/no flag, so no worker or public page can ever leak the real details from this model.
 *
 * Lifecycle (status): DRAFT -> PENDING -> APPROVED, or REJECTED, or NEEDS_CORRECTION (then back to PENDING).
 * A property is public only when status is APPROVED and isActive is true. Sold ones stay public with a red seal.
 */

/** A photo. Before approval `path` is in the private bucket. After approval `publicUrl` points to the public copy. */
const imageSchema = new Schema(
  {
    path: { type: String, required: true, trim: true, maxlength: 200 },
    publicUrl: { type: String, default: '', trim: true, maxlength: 500 },
    isCover: { type: Boolean, default: false },
  },
  { _id: false },
);

const propertySchema = new Schema(
  {
    /** PE-2026-00124. Made once, never changed, never reused. */
    propertyId: {
      type: String,
      required: [true, 'Property ID is required.'],
      trim: true,
      uppercase: true,
      match: [PROPERTY_ID_REGEX, 'Invalid property ID.'],
    },

    title: { type: String, required: [true, 'Title is required.'], trim: true, maxlength: [120, 'Title is too long.'] },
    // A draft may not have a category or type yet, so an empty value is allowed.
    category: { type: String, enum: [...CATEGORY_KEYS, ''], default: '' },
    subtype: { type: String, default: '', trim: true, maxlength: 40 },
    listingType: { type: String, enum: [...LISTING_TYPES], default: 'SALE' },
    description: { type: String, default: '', trim: true, maxlength: [2000, 'Description is too long.'] },

    price: { type: Number, default: null, min: [0, 'Price cannot be negative.'] },
    priceOnRequest: { type: Boolean, default: false },
    area: { type: Number, default: null, min: [0, 'Area cannot be negative.'] },
    areaUnit: { type: String, enum: [...AREA_UNIT_VALUES], default: 'SQFT' },
    bedrooms: { type: Number, default: null, min: 0, max: 50 },
    features: {
      type: [String],
      default: [],
      validate: { validator: (v: string[]) => v.length <= MAX_FEATURES, message: `At most ${MAX_FEATURES} features.` },
    },

    // Place. Empty is allowed while it is still a draft.
    state: { type: String, default: '', trim: true, maxlength: 60 },
    district: { type: String, default: '', trim: true, maxlength: 60 },
    city: { type: String, default: '', trim: true, maxlength: 80 },
    /** The exact address: for the team only. The website shows the area, district and landmark. */
    address: { type: String, default: '', trim: true, maxlength: 200 },
    landmark: { type: String, default: '', trim: true, maxlength: 100 },

    images: {
      type: [imageSchema],
      default: [],
      validate: { validator: (v: unknown[]) => v.length <= MAX_IMAGES, message: `At most ${MAX_IMAGES} photos.` },
    },

    status: { type: String, enum: [...PROPERTY_STATUSES], default: 'DRAFT' },
    /** worker = entered by a worker. customer = sent through the Sell page. */
    source: { type: String, enum: ['worker', 'customer'], default: 'worker' },
    /** The worker who entered it. Empty for customer requests. */
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    submittedAt: { type: Date },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: { type: Date },
    rejectionReason: { type: String, default: '', trim: true, maxlength: 500 },
    correctionNote: { type: String, default: '', trim: true, maxlength: 500 },

    /** The CEO can hide an approved listing without deleting it. */
    isActive: { type: Boolean, default: true },

    // Sold out: the red seal on the website and in the worker portal.
    isSold: { type: Boolean, default: false },
    soldAt: { type: Date, default: null },
    soldBy: { type: Schema.Types.ObjectId, ref: 'User' },
    soldNote: { type: String, default: '', trim: true, maxlength: 200 },

    // The only owner information kept on this record. The real details are in OwnerContact.
    ownerPhoneMasked: { type: String, default: '', trim: true, maxlength: 20 },
    hasOwnerContact: { type: Boolean, default: false },

    // Sale requests: the CEO marks that the customer was phoned.
    ceoContactedAt: { type: Date },
    ceoContactedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

/* ---------- indexes (each one serves a screen of the website or the panels) ---------- */
propertySchema.index({ propertyId: 1 }, { unique: true });

// Website: the home page, the Buy page (newest first, available before sold) and the sitemap
propertySchema.index({ status: 1, isActive: 1, isSold: 1, createdAt: -1 });
propertySchema.index({ status: 1, isActive: 1, state: 1, district: 1, isSold: 1, createdAt: -1 });
propertySchema.index({ status: 1, isActive: 1, category: 1, subtype: 1, isSold: 1, createdAt: -1 });
propertySchema.index({ status: 1, isActive: 1, updatedAt: -1 });

// Worker portal: my records, my status counts, my "submitted today" count
propertySchema.index({ submittedBy: 1, status: 1, updatedAt: -1 });
propertySchema.index({ submittedBy: 1, submittedAt: -1 });

// CEO panel: approval queue, sale requests, all properties, recently sold
propertySchema.index({ status: 1, source: 1, submittedAt: 1 });
propertySchema.index({ source: 1, status: 1, createdAt: 1 });
propertySchema.index({ status: 1, updatedAt: -1 });
propertySchema.index({ isSold: 1, soldAt: -1 });

// Typed loosely on purpose: pages build their search filters as plain objects. See the notes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Property: Model<any> = (models.Property as Model<any> | undefined) ?? model('Property', propertySchema);

export default Property;