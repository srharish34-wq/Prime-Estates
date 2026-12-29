import { Schema, model, models, type Model } from 'mongoose';

/**
 * One slide of the home page slider. The CEO can have at most 25 (the routes enforce that, not this model).
 * `order` decides the position (0 = first). `imagePath` is where the file sits in the public bucket,
 * so the file can be deleted when the slide is replaced or removed.
 */

// '' (no button) or a path on this site (/buy) or a full https address. Anything else is refused.
const LINK = /^(\/(?!\/)[^\s\\]*|https:\/\/[^\s]+)$/;

const bannerSchema = new Schema(
  {
    imageUrl: {
      type: String,
      required: [true, 'A slide needs an image.'],
      trim: true,
      maxlength: 500,
      validate: { validator: (v: string) => /^https:\/\//.test(v), message: 'The image address must start with https://' },
    },
    imagePath: { type: String, default: '', trim: true, maxlength: 200 },
    headline: { type: String, default: '', trim: true, maxlength: [80, 'Headline is too long.'] },
    subheadline: { type: String, default: '', trim: true, maxlength: [160, 'Small text is too long.'] },
    buttonText: { type: String, default: '', trim: true, maxlength: [30, 'Button text is too long.'] },
    link: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
      validate: { validator: (v: string) => v === '' || LINK.test(v), message: 'The link must start with / or https://' },
    },
    isActive: { type: Boolean, default: true },
    order: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true },
);

// The home page: visible slides in order. The CEO page: every slide in order.
bannerSchema.index({ isActive: 1, order: 1, createdAt: 1 });
bannerSchema.index({ order: 1, createdAt: 1 });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Banner: Model<any> = (models.Banner as Model<any> | undefined) ?? model('Banner', bannerSchema);

export default Banner;