import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DELETE, POST } from '@/app/api/ceo/properties/[id]/sold/route';
import { workerPropertySchema, salePropertySchema } from '@/lib/validators/property';

/**
 * Proves that only the CEO can mark a property as SOLD OUT (or bring it back).
 *   - the route refuses everybody who is not the CEO, and refuses cross-site requests
 *   - only an APPROVED property that is not already sold can be marked, in one atomic step
 *   - workers and customers cannot sneak "sold" into a form (their schemas drop it)
 *   - in the whole code base, "isSold" is only ever written inside the CEO's folders
 */

const mocks = vi.hoisted(() => ({
  requireApiRole: vi.fn(),
  rateLimit: vi.fn(),
  audit: vi.fn(),
  notifyUser: vi.fn(),
  connectDB: vi.fn(),
  revalidatePath: vi.fn(),
  findOneAndUpdate: vi.fn(),
  findOne: vi.fn(),
}));

vi.mock('@/lib/rbac', () => ({ requireApiRole: mocks.requireApiRole }));
vi.mock('@/lib/rate-limit', () => ({ rateLimit: mocks.rateLimit }));
vi.mock('@/lib/audit', () => ({ audit: mocks.audit }));
vi.mock('@/lib/notify', () => ({ notifyUser: mocks.notifyUser }));
vi.mock('@/lib/db', () => ({ connectDB: mocks.connectDB }));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('@/models/Property', () => ({ default: { findOneAndUpdate: mocks.findOneAndUpdate, findOne: mocks.findOne } }));

const ID = 'PE-2026-00124';
const CEO_ID = '64b7f0c2a1b2c3d4e5f60001';
const WORKER_ID = '64b7f0c2a1b2c3d4e5f60002';
const URL_FOR = `http://localhost:3000/api/ceo/properties/${ID}/sold`;

type Chain = Record<'select' | 'lean', ReturnType<typeof vi.fn>>;
function chain(result: unknown): Chain {
  const q = {} as Chain;
  q.select = vi.fn(() => q);
  q.lean = vi.fn(() => Promise.resolve(result));
  return q;
}

/** `role` is who is logged in. The route asks for the CEO, so any other role gets null (not allowed). */
function loggedInAs(role: string | null) {
  mocks.requireApiRole.mockImplementation(async (wanted: string) =>
    role !== null && role === wanted ? { id: CEO_ID, name: 'Sreekumar', email: '', role, workerId: '', mustChangePassword: false } : null,
  );
}

const approvedProperty = () => chain({ title: 'Modern house', submittedBy: { toString: () => WORKER_ID } });

function post(body?: unknown, headers: Record<string, string> = {}) {
  const req = new NextRequest(URL_FOR, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return POST(req, { params: { id: ID } });
}
const remove = () => DELETE(new NextRequest(URL_FOR, { method: 'DELETE' }), { params: { id: ID } });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.connectDB.mockResolvedValue(undefined);
  mocks.rateLimit.mockResolvedValue({ ok: true, retryAfter: 0 });
  mocks.audit.mockResolvedValue(undefined);
  mocks.notifyUser.mockResolvedValue(undefined);
  loggedInAs('CEO');
});

/* ====================== who may do it ====================== */

describe('only the CEO may mark a property as sold out', () => {
  it.each(['WORKER', 'CUSTOMER', null])('a %s gets 401 and nothing changes', async (role) => {
    loggedInAs(role);
    mocks.findOneAndUpdate.mockReturnValue(approvedProperty());
    const res = await post({ note: 'sold' });

    expect(res.status).toBe(401);
    expect(mocks.requireApiRole).toHaveBeenCalledWith('CEO');
    expect(mocks.findOneAndUpdate).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.notifyUser).not.toHaveBeenCalled();
  });

  it.each(['WORKER', 'CUSTOMER', null])('a %s cannot bring a sold property back either', async (role) => {
    loggedInAs(role);
    const res = await remove();
    expect(res.status).toBe(401);
    expect(mocks.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('a request that comes from another website is refused before anything else', async () => {
    const res = await post({ note: 'sold' }, { origin: 'https://evil.example', host: 'localhost:3000' });
    expect(res.status).toBe(403);
    expect(mocks.requireApiRole).not.toHaveBeenCalled();
    expect(mocks.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('a request from this site is accepted', async () => {
    mocks.findOneAndUpdate.mockReturnValue(approvedProperty());
    const res = await post({}, { origin: 'http://localhost:3000', 'x-forwarded-host': 'localhost:3000' });
    expect(res.status).toBe(200);
  });

  it('a broken property id gives 404 without touching the database', async () => {
    const res = await POST(new NextRequest(URL_FOR, { method: 'POST' }), { params: { id: 'nope' } });
    expect(res.status).toBe(404);
    expect(mocks.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('too many changes in a short time are slowed down', async () => {
    mocks.rateLimit.mockResolvedValue({ ok: false, retryAfter: 42 });
    const res = await post({});
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('42');
    expect(mocks.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

/* ====================== marking sold ====================== */

describe('marking a property as sold out', () => {
  it('changes only an approved property that is not sold yet, in one step', async () => {
    mocks.findOneAndUpdate.mockReturnValue(approvedProperty());
    const res = await post({ note: 'Sold to a private buyer' });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, propertyId: ID, isSold: true });
    expect(mocks.findOneAndUpdate).toHaveBeenCalledTimes(1);

    const [filter, update] = mocks.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ propertyId: ID, status: 'APPROVED', isSold: { $ne: true } });
    expect(update.$set).toMatchObject({ isSold: true, soldBy: CEO_ID, soldNote: 'Sold to a private buyer' });
  });

  it('uses "now" as the sold date when none is given', async () => {
    mocks.findOneAndUpdate.mockReturnValue(approvedProperty());
    await post();
    const soldAt = mocks.findOneAndUpdate.mock.calls[0][1].$set.soldAt as Date;
    expect(Math.abs(Date.now() - soldAt.getTime())).toBeLessThan(5000);
  });

  it('keeps a sold date from the past (noon, India time)', async () => {
    mocks.findOneAndUpdate.mockReturnValue(approvedProperty());
    await post({ soldOn: '2020-01-01' });
    expect(mocks.findOneAndUpdate.mock.calls[0][1].$set.soldAt).toEqual(new Date('2020-01-01T12:00:00+05:30'));
  });

  it('writes the audit log, tells the worker, and refreshes the website pages', async () => {
    mocks.findOneAndUpdate.mockReturnValue(approvedProperty());
    await post({ note: 'sold' });

    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ actorId: CEO_ID, action: 'PROPERTY_SOLD', entityType: 'Property', entityId: ID }));
    expect(mocks.notifyUser).toHaveBeenCalledWith(expect.objectContaining({ userId: WORKER_ID, type: 'SOLD' }));
    const refreshed = mocks.revalidatePath.mock.calls.map((c) => c[0]);
    expect(refreshed).toEqual(expect.arrayContaining(['/', '/buy', `/property/${ID}`]));
  });

  it('a customer sale request has no worker to notify', async () => {
    mocks.findOneAndUpdate.mockReturnValue(chain({ title: 'Plot', submittedBy: null }));
    const res = await post({});
    expect(res.status).toBe(200);
    expect(mocks.notifyUser).not.toHaveBeenCalled();
  });

  it('a notification problem does not undo the sale', async () => {
    mocks.findOneAndUpdate.mockReturnValue(approvedProperty());
    mocks.notifyUser.mockRejectedValue(new Error('mail down'));
    const res = await post({});
    expect(res.status).toBe(200);
  });

  it('refuses a property that is not approved yet', async () => {
    mocks.findOneAndUpdate.mockReturnValue(chain(null));
    mocks.findOne.mockReturnValue(chain({ status: 'PENDING', isSold: false }));
    const res = await post({});
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/approved/i);
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.notifyUser).not.toHaveBeenCalled();
  });

  it('refuses a property that is already sold (a double click does nothing)', async () => {
    mocks.findOneAndUpdate.mockReturnValue(chain(null));
    mocks.findOne.mockReturnValue(chain({ status: 'APPROVED', isSold: true }));
    const res = await post({});
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already/i);
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it('a property that does not exist gives 404', async () => {
    mocks.findOneAndUpdate.mockReturnValue(chain(null));
    mocks.findOne.mockReturnValue(chain(null));
    expect((await post({})).status).toBe(404);
  });

  it('refuses a sold date in the future', async () => {
    const res = await post({ soldOn: '2999-01-01' });
    expect(res.status).toBe(400);
    expect((await res.json()).fieldErrors).toHaveProperty('soldOn');
    expect(mocks.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refuses a date in the wrong format and a note that is too long', async () => {
    const badDate = await post({ soldOn: '14/12/2026' });
    expect(badDate.status).toBe(400);
    expect((await badDate.json()).fieldErrors).toHaveProperty('soldOn');

    const longNote = await post({ note: 'x'.repeat(201) });
    expect(longNote.status).toBe(400);
    expect((await longNote.json()).fieldErrors).toHaveProperty('note');
    expect(mocks.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

/* ====================== making it available again ====================== */

describe('making a sold property available again', () => {
  it('removes the sold mark and the date', async () => {
    mocks.findOneAndUpdate.mockReturnValue(approvedProperty());
    const res = await remove();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, propertyId: ID, isSold: false, soldAt: null });
    const [filter, update] = mocks.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ propertyId: ID, isSold: true });
    expect(update.$set).toEqual({ isSold: false, soldAt: null, soldNote: '' });
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ actorId: CEO_ID, action: 'PROPERTY_AVAILABLE', entityId: ID }));
  });

  it('refuses a property that was not sold', async () => {
    mocks.findOneAndUpdate.mockReturnValue(chain(null));
    mocks.findOne.mockReturnValue(chain({ _id: 'x' }));
    expect((await remove()).status).toBe(409);
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it('a property that does not exist gives 404', async () => {
    mocks.findOneAndUpdate.mockReturnValue(chain(null));
    mocks.findOne.mockReturnValue(chain(null));
    expect((await remove()).status).toBe(404);
  });
});

/* ====================== a worker or customer cannot sneak "sold" in ====================== */

describe('forms cannot carry the sold mark', () => {
  const EXTRAS = { isSold: true, soldAt: '2026-01-01', soldBy: CEO_ID, soldNote: 'x', status: 'APPROVED', isActive: true, submittedBy: CEO_ID, source: 'customer' };

  it('the worker form drops sold, status and owner-of-record fields', () => {
    const parsed = workerPropertySchema(WORKER_ID).safeParse({ action: 'draft', title: 'Test house', ...EXTRAS });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      for (const key of Object.keys(EXTRAS)) expect(Object.keys(parsed.data), key).not.toContain(key);
    }
  });

  it('the customer sale form drops them too', () => {
    const draftKey = 'abcd1234-ef56';
    const parsed = salePropertySchema.safeParse({
      title: 'Apartment near the main road',
      category: 'RESIDENTIAL',
      subtype: 'APARTMENT',
      priceOnRequest: false,
      price: 4500000,
      area: 1200,
      areaUnit: 'SQFT',
      bedrooms: 3,
      description: 'A well kept apartment close to the main road and the school.',
      state: 'Tamil Nadu',
      district: 'Coimbatore',
      address: '12 Main Road',
      images: [{ path: `sale/${draftKey}/123e4567-e89b-12d3-a456-426614174000.jpg` }],
      draftKey,
      ownerName: 'Priya',
      ownerPhone: '9876543210',
      consent: true,
      ...EXTRAS,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      for (const key of Object.keys(EXTRAS)) expect(Object.keys(parsed.data), key).not.toContain(key);
    }
  });
});

describe('the property record', () => {
  let Property: { new (data: object): { isSold: boolean; isActive: boolean; soldAt: unknown }; schema: { path(name: string): unknown } };

  beforeAll(async () => {
    // Build the model without connecting to any database.
    mongoose.set('autoIndex', false);
    mongoose.set('autoCreate', false);
    Property = (await vi.importActual<{ default: typeof Property }>('@/models/Property')).default;
  });

  it('starts as available, and has room for who sold it and why', () => {
    const doc = new Property({ propertyId: ID, title: 'House' });
    expect(doc.isSold).toBe(false);
    expect(doc.isActive).toBe(true);
    expect(doc.soldAt).toBeNull();
    for (const field of ['isSold', 'soldAt', 'soldBy', 'soldNote']) expect(Property.schema.path(field), field).toBeDefined();
  });
});

/* ====================== the source code itself ====================== */

const SRC = fileURLToPath(new URL('../src', import.meta.url));

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}
const rel = (file: string) => path.relative(SRC, file).split(path.sep).join('/');

describe('the whole code base', () => {
  it('only the CEO folders ever write the sold mark', () => {
    const writers = walk(SRC)
      .filter((f) => /\.tsx?$/.test(f))
      .filter((f) => /\$set:\s*\{[^}]*\bisSold\b/.test(readFileSync(f, 'utf8')))
      .map(rel);

    // The sold-out page and the sold route (each marks and un-marks), so at least two files.
    expect(writers.length).toBeGreaterThanOrEqual(2);
    const outside = writers.filter((f) => !f.startsWith('app/ceo/') && !f.startsWith('app/api/ceo/'));
    expect(outside).toEqual([]);
  });
});