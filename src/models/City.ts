import { Schema, model, models, type Model } from 'mongoose';

/** A city, town or locality inside one district. `state` is kept here too, so counting by state is quick. */

const citySchema = new Schema({
  name: { type: String, required: [true, 'City name is required.'], trim: true, maxlength: 80 },
  district: { type: Schema.Types.ObjectId, ref: 'District', required: [true, 'District is required.'] },
  state: { type: Schema.Types.ObjectId, ref: 'State', required: [true, 'State is required.'] },
});

// A name can appear once per district. Not case-sensitive. Also serves "all cities of a district".
citySchema.index({ district: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
citySchema.index({ state: 1 });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const City: Model<any> = (models.City as Model<any> | undefined) ?? model('City', citySchema);

export default City;