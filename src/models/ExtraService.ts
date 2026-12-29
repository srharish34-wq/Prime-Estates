import { Schema, model, models, type Model } from 'mongoose';

/**
 * The ONE extra-service banner on the home page (it opens the CEO's other website in a new tab).
 * There is only ever one record. `key` always holds the same word and is unique, so a second record
 * can never be created, even if two saves happen at the same instant.
 *
 * IMPORTANT: this model has NO default values for title, content, buttonText, url or isActive.
 * Until the CEO saves once, the website uses the starting texts from lib/site-config.ts, and a missing
 * isActive counts as "shown". Leaving defaults out also avoids a clash with the routes that fill in
 * missing fields themselves when the very first save creates the record.
 */

const ONLY_HTTPS = (v: string) => v === '' || /^https:\/\/[^\s]+$/.test(v);

const extraServiceSchema = new Schema(
  {
    key: { type: String, default: 'main', immutable: true },
    title: { type: String, trim: true, maxlength: [60, 'Title is too long.'] },
    content: { type: String, trim: true, maxlength: [300, 'Description is too long.'] },
    imageUrl: { type: String, trim: true, maxlength: 500, validate: { validator: ONLY_HTTPS, message: 'The image address must start with https://' } },
    imagePath: { type: String, trim: true, maxlength: 200 },
    buttonText: { type: String, trim: true, maxlength: [30, 'Button text is too long.'] },
    /** The other website. A full https address only. */
    url: { type: String, trim: true, maxlength: 500, validate: { validator: ONLY_HTTPS, message: 'The website address must start with https://' } },
    isActive: { type: Boolean },
  },
  { timestamps: true },
);

extraServiceSchema.index({ key: 1 }, { unique: true });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ExtraService: Model<any> = (models.ExtraService as Model<any> | undefined) ?? model('ExtraService', extraServiceSchema);

export default ExtraService;