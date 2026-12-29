import { Schema, model, models, type Model } from 'mongoose';
import { REVIEW_NOTES } from '@/lib/validators/enquiry';

/**
 * A client review. Nothing a visitor writes is public until the CEO publishes it.
 *   Visitor review : isApproved false, isHidden false  -> "waiting for approval"
 *   Published      : isApproved true
 *   Hidden         : isHidden true (the CEO took it down)
 * The CEO can also add a real review they received (source "ceo"), which is published at once.
 * There are NO sample reviews in this project. An empty collection simply shows no reviews.
 */

const reviewSchema = new Schema(
  {
    name: { type: String, required: [true, 'Name is required.'], trim: true, minlength: 2, maxlength: [60, 'Name is too long.'] },
    /** City or company, optional. */
    location: { type: String, default: '', trim: true, maxlength: 60 },
    rating: {
      type: Number,
      required: [true, 'Rating is required.'],
      min: [1, 'Rating must be from 1 to 5.'],
      max: [5, 'Rating must be from 1 to 5.'],
      validate: { validator: Number.isInteger, message: 'Rating must be a whole number.' },
    },
    text: { type: String, required: [true, 'Review text is required.'], trim: true, maxlength: [600, 'The review is too long.'] },
    /** What the client did with the company, for example "Bought a property". Optional. */
    note: { type: String, enum: ['', ...REVIEW_NOTES], default: '' },

    isApproved: { type: Boolean, default: false },
    isHidden: { type: Boolean, default: false },
    /** visitor = sent through the website, ceo = added by the CEO. */
    source: { type: String, enum: ['visitor', 'ceo'], default: 'visitor' },
  },
  { timestamps: true },
);

// The website: published reviews, newest first
reviewSchema.index({ isApproved: 1, createdAt: -1 });
// The CEO tabs: waiting and hidden
reviewSchema.index({ isHidden: 1, createdAt: -1 });
// The double-click guard: "was this exact review just sent?"
reviewSchema.index({ name: 1, createdAt: -1 });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Review: Model<any> = (models.Review as Model<any> | undefined) ?? model('Review', reviewSchema);

export default Review;