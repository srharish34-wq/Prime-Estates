import { Schema, model, models, type Model } from 'mongoose';

/** A district such as Coimbatore, inside one state. */

const districtSchema = new Schema({
  name: { type: String, required: [true, 'District name is required.'], trim: true, maxlength: 60 },
  state: { type: Schema.Types.ObjectId, ref: 'State', required: [true, 'State is required.'] },
});

// A district name can appear once per state (the same name in two states is fine). Not case-sensitive.
// This index also serves "all districts of a state", because state comes first.
districtSchema.index({ state: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const District: Model<any> = (models.District as Model<any> | undefined) ?? model('District', districtSchema);

export default District;