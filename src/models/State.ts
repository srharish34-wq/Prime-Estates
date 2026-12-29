import { Schema, model, models, type Model } from 'mongoose';

/** A state such as Tamil Nadu. The location lists on the website and in the forms all come from here. */

const stateSchema = new Schema({
  name: { type: String, required: [true, 'State name is required.'], trim: true, maxlength: 60 },
  /** Optional short code, for example TN. */
  code: { type: String, trim: true, uppercase: true, maxlength: 4 },
});

// "tamil nadu" and "Tamil Nadu" are the same state. Queries use the same collation, so this index is used.
stateSchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const State: Model<any> = (models.State as Model<any> | undefined) ?? model('State', stateSchema);

export default State;