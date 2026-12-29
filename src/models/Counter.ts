import { Schema, model, models, type Model } from 'mongoose';

/**
 * Hands out numbers that must never repeat. The _id is the name of the counter and `seq` is the last number given.
 *   worker          -> W-001, W-002 ...                (lib: staff pages and routes)
 *   property-2026   -> PE-2026-00001, 00002 ...        (lib/property-id.ts, one counter per year)
 * A number is given out in ONE step on the database (the +1 and the read are a single action),
 * so two workers saving at the same moment can never get the same number.
 *
 * Do not edit a counter by hand. Lowering a property counter would hand out IDs that already exist.
 *
 * IMPORTANT: `seq` has NO default on purpose. The code creates a counter with {$inc: {seq: 1}}. A default of 0
 * would make Mongoose also try to set seq to 0 in the same update, which MongoDB refuses as a conflict.
 * A counter that does not exist yet simply starts at 1.
 */

const counterSchema = new Schema(
  {
    // The counter's name, written by the code (for example "worker"). It is the record's id.
    _id: { type: String, required: true },
    seq: { type: Number, min: 0 },
  },
  { versionKey: false },
);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Counter: Model<any> = (models.Counter as Model<any> | undefined) ?? model('Counter', counterSchema);

export default Counter;