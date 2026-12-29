import { connectDB } from '@/lib/db';
import Counter from '@/models/Counter';

/**
 * Makes the next Property ID: PE-2026-00001, PE-2026-00002 ...
 *  - One counter per year, named "property-<year>" (the year is the India-time year), so every year starts again at 00001.
 *  - Each number is handed out exactly once, even when many workers save at the same moment (MongoDB does the +1 in one step).
 *  - Numbers are never reused. If a draft is deleted, its number is simply skipped.
 *
 * The ID has 5 digits everywhere in this project (lists, search, links all check for it),
 * so this file refuses to go past 99999 in a year instead of silently making an ID the website would not recognise.
 * See the note under this file if you expect more than that.
 */

export const MAX_SEQ = 99_999;
const IST_MS = 5.5 * 60 * 60 * 1000;
const ID_PATTERN = /^PE-\d{4}-\d{5}$/;

const yearIST = () => new Date(Date.now() + IST_MS).getUTCFullYear();
const isDuplicateKey = (err: unknown) => (err as { code?: number } | null)?.code === 11000;

/** True for a correctly shaped Property ID such as PE-2026-00124. */
export const isPropertyId = (value: string) => ID_PATTERN.test(value);

export async function nextPropertyId(): Promise<string> {
  await connectDB();

  const year = yearIST();
  const counterId = `property-${year}`;

  let seq = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const doc = await Counter.findOneAndUpdate({ _id: counterId }, { $inc: { seq: 1 } }, { upsert: true, new: true }).lean<{ seq: number } | null>();
      seq = doc?.seq ?? 0;
      break;
    } catch (err) {
      // Two saves at the very first moment of a year can both try to create the counter. The second one just tries again.
      if (isDuplicateKey(err) && attempt < 2) continue;
      throw err;
    }
  }

  if (!Number.isInteger(seq) || seq < 1) throw new Error('Could not generate a property ID.');
  if (seq > MAX_SEQ) {
    throw new Error(`Property ID limit reached for ${year} (${MAX_SEQ} records). The ID format must be extended before more can be saved.`);
  }

  return `PE-${year}-${String(seq).padStart(5, '0')}`;
}