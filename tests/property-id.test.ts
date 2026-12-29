import mongoose from 'mongoose';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROPERTY_ID_REGEX } from '@/lib/constants';
import { MAX_SEQ, isPropertyId, nextPropertyId } from '@/lib/property-id';

/**
 * Proves that Property IDs (PE-2026-00124) never repeat.
 * The real guarantee comes from MongoDB, which adds 1 to the counter in a single step (so two workers saving at
 * the same moment get different numbers). These tests check that our code relies only on that counter,
 * keeps a separate counter per year (India time), refuses to go past 99,999, and that the database also
 * has a "no duplicates" rule on the property id as a last safety net.
 */

const mocks = vi.hoisted(() => ({
  connectDB: vi.fn(),
  findOneAndUpdate: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ connectDB: mocks.connectDB }));
vi.mock('@/models/Counter', () => ({ default: { findOneAndUpdate: mocks.findOneAndUpdate } }));

/** A stand-in counter that adds 1 in one step, like MongoDB's $inc does. */
function fakeCounter(start: Record<string, number> = {}) {
  const store = new Map(Object.entries(start));
  mocks.findOneAndUpdate.mockImplementation((filter: { _id: string }, update: { $inc: { seq: number } }) => {
    const next = (store.get(filter._id) ?? 0) + update.$inc.seq;
    store.set(filter._id, next);
    return { lean: () => Promise.resolve({ seq: next }) };
  });
  return store;
}

const duplicateKeyError = () => Object.assign(new Error('E11000 duplicate key error'), { code: 11000 });

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-06-15T10:00:00Z'));
  mocks.connectDB.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('making the next property id', () => {
  it('starts at 00001 and counts up one at a time', async () => {
    fakeCounter();
    expect(await nextPropertyId()).toBe('PE-2026-00001');
    expect(await nextPropertyId()).toBe('PE-2026-00002');
    expect(await nextPropertyId()).toBe('PE-2026-00003');
  });

  it('carries on from the number already in the database', async () => {
    fakeCounter({ 'property-2026': 123 });
    expect(await nextPropertyId()).toBe('PE-2026-00124');
  });

  it('always has the shape the whole website expects', async () => {
    fakeCounter({ 'property-2026': 41 });
    const id = await nextPropertyId();
    expect(id).toMatch(PROPERTY_ID_REGEX);
    expect(isPropertyId(id)).toBe(true);
  });

  it('asks the counter to add 1 in a single step (and create it if it does not exist)', async () => {
    fakeCounter();
    await nextPropertyId();
    expect(mocks.findOneAndUpdate).toHaveBeenCalledWith({ _id: 'property-2026' }, { $inc: { seq: 1 } }, { upsert: true, new: true });
  });

  it('500 workers saving at the same moment never get the same id', async () => {
    fakeCounter();
    const ids = await Promise.all(Array.from({ length: 500 }, () => nextPropertyId()));

    expect(new Set(ids).size).toBe(500);
    const numbers = ids.map((id) => Number(id.split('-')[2])).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 500 }, (_, i) => i + 1));
  });

  it('numbers are never reused, so a deleted draft simply leaves a gap', async () => {
    fakeCounter();
    const first = await nextPropertyId();
    // ...the draft with this id is deleted. Nothing gives the number back...
    const second = await nextPropertyId();
    expect(second).not.toBe(first);
    expect(Number(second.split('-')[2])).toBe(Number(first.split('-')[2]) + 1);
  });
});

describe('years (India time)', () => {
  it('the last second of the year still belongs to that year', async () => {
    vi.setSystemTime(new Date('2026-12-31T18:29:59Z')); // 23:59:59 on 31 December in India
    fakeCounter();
    expect(await nextPropertyId()).toBe('PE-2026-00001');
  });

  it('the new year starts at midnight India time, not midnight UTC', async () => {
    vi.setSystemTime(new Date('2026-12-31T18:30:00Z')); // 00:00:00 on 1 January in India
    fakeCounter({ 'property-2026': 800 });
    expect(await nextPropertyId()).toBe('PE-2027-00001');
  });

  it('each year has its own counter, so the same number in two years is still a different id', async () => {
    fakeCounter();
    vi.setSystemTime(new Date('2026-06-15T10:00:00Z'));
    const a = await nextPropertyId();
    vi.setSystemTime(new Date('2027-06-15T10:00:00Z'));
    const b = await nextPropertyId();
    expect(a).toBe('PE-2026-00001');
    expect(b).toBe('PE-2027-00001');
    expect(a).not.toBe(b);
  });
});

describe('when something goes wrong', () => {
  it('stops at 99,999 instead of making an id the website would not recognise', async () => {
    fakeCounter({ 'property-2026': MAX_SEQ - 1 });
    expect(await nextPropertyId()).toBe('PE-2026-99999');
    await expect(nextPropertyId()).rejects.toThrow(/limit reached/i);
  });

  it('tries again when two saves create the very first counter at the same instant', async () => {
    fakeCounter();
    mocks.findOneAndUpdate.mockImplementationOnce(() => ({ lean: () => Promise.reject(duplicateKeyError()) }));
    expect(await nextPropertyId()).toBe('PE-2026-00001');
    expect(mocks.findOneAndUpdate).toHaveBeenCalledTimes(2);
  });

  it('gives up after three duplicate-key failures in a row', async () => {
    mocks.findOneAndUpdate.mockImplementation(() => ({ lean: () => Promise.reject(duplicateKeyError()) }));
    await expect(nextPropertyId()).rejects.toThrow(/E11000/);
    expect(mocks.findOneAndUpdate).toHaveBeenCalledTimes(3);
  });

  it('any other database error is passed on at once', async () => {
    mocks.findOneAndUpdate.mockImplementation(() => ({ lean: () => Promise.reject(new Error('network down')) }));
    await expect(nextPropertyId()).rejects.toThrow('network down');
    expect(mocks.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it('a lost connection is passed on', async () => {
    mocks.connectDB.mockRejectedValue(new Error('cannot connect'));
    await expect(nextPropertyId()).rejects.toThrow('cannot connect');
  });

  it('an empty answer from the counter never becomes an id', async () => {
    mocks.findOneAndUpdate.mockImplementation(() => ({ lean: () => Promise.resolve(null) }));
    await expect(nextPropertyId()).rejects.toThrow('Could not generate a property ID.');
  });
});

describe('what counts as a property id', () => {
  it.each(['PE-2026-00001', 'PE-2026-00124', 'PE-2027-99999'])('%s is valid', (id) => {
    expect(isPropertyId(id)).toBe(true);
  });

  it.each(['', 'pe-2026-00124', 'PE-2026-124', 'PE-2026-001245', 'PE-26-00124', 'XX-2026-00124', ' PE-2026-00124', 'PE-2026-00124 ', 'PE-2026-0012a'])(
    '"%s" is not valid',
    (id) => {
      expect(isPropertyId(id)).toBe(false);
    },
  );
});

describe('the database is the last safety net', () => {
  let Property: {
    new (data: object): { validateSync(): { errors: Record<string, unknown> } | undefined; propertyId: string };
    schema: { indexes(): [Record<string, number>, { unique?: boolean }][] };
  };

  beforeAll(async () => {
    // Build the model without connecting to any database.
    mongoose.set('autoIndex', false);
    mongoose.set('autoCreate', false);
    Property = (await vi.importActual<{ default: typeof Property }>('@/models/Property')).default;
  });

  it('has a "no two properties with the same id" rule', () => {
    const rule = Property.schema.indexes().find(([fields]) => Object.keys(fields).join() === 'propertyId');
    expect(rule).toBeDefined();
    expect(rule?.[1].unique).toBe(true);
  });

  it('refuses an id with the wrong shape', () => {
    const bad = new Property({ propertyId: 'not-an-id', title: 'House' }).validateSync();
    expect(bad?.errors).toHaveProperty('propertyId');
  });

  it('accepts a good id, and writes a lower-case one in capitals', () => {
    const good = new Property({ propertyId: 'pe-2026-00124', title: 'House' });
    expect(good.propertyId).toBe('PE-2026-00124');
    expect(good.validateSync()?.errors ?? {}).not.toHaveProperty('propertyId');
  });
});