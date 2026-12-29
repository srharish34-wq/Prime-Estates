import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as getOwner } from '@/app/api/ceo/properties/[id]/owner/route';
import { audit } from '@/lib/audit';
import { decrypt, encrypt, hashPhone } from '@/lib/crypto';
import { maskPhone } from '@/lib/mask';
import { getPublicProperty, listPublicProperties } from '@/lib/public-queries';
import { getWorkerProperty, listDrafts, listWorkerProperties } from '@/lib/worker-queries';

/**
 * Proves that an owner's name, phone number and email stay private.
 *   - the phone is masked and encrypted
 *   - nothing a worker or a visitor can load ever contains owner details, even if the database record had them
 *   - the CEO's owner route is the only door, it needs the CEO role, and it logs every view BEFORE showing anything
 *   - the audit log never keeps phones or emails
 *   - the code a worker or visitor can reach never decrypts anything
 */

const TEST_KEY = Buffer.alloc(32, 7).toString('base64');
process.env.OWNER_DATA_ENCRYPTION_KEY = TEST_KEY;

const mocks = vi.hoisted(() => ({
  connectDB: vi.fn(),
  propertyFindOne: vi.fn(),
  propertyFind: vi.fn(),
  propertyCount: vi.fn(),
  propertyAggregate: vi.fn(),
  ownerFindOne: vi.fn(),
  auditCreate: vi.fn(),
  signedUrlsFor: vi.fn(),
  requireApiRole: vi.fn(),
  rateLimit: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ connectDB: mocks.connectDB }));
vi.mock('@/models/Property', () => ({
  default: { findOne: mocks.propertyFindOne, find: mocks.propertyFind, countDocuments: mocks.propertyCount, aggregate: mocks.propertyAggregate },
}));
vi.mock('@/models/OwnerContact', () => ({ default: { findOne: mocks.ownerFindOne } }));
vi.mock('@/models/AuditLog', () => ({ default: { create: mocks.auditCreate } }));
vi.mock('@/models/Notification', () => ({ default: {} }));
vi.mock('@/models/Banner', () => ({ default: {} }));
vi.mock('@/models/ExtraService', () => ({ default: {} }));
vi.mock('@/models/Review', () => ({ default: {} }));
vi.mock('@/lib/supabase', () => ({ signedUrlsFor: mocks.signedUrlsFor }));
vi.mock('@/lib/rbac', () => ({ requireApiRole: mocks.requireApiRole }));
vi.mock('@/lib/rate-limit', () => ({ rateLimit: mocks.rateLimit }));

/* ---------- fixtures ---------- */
const WORKER = '64b7f0c2a1b2c3d4e5f60002';
const OTHER_WORKER = '64b7f0c2a1b2c3d4e5f60009';
const CEO = '64b7f0c2a1b2c3d4e5f60001';
const PROPERTY_ID = 'PE-2026-00124';

const SECRET_NAME = 'Mr. Secret Owner';
const SECRET_PHONE = '9876543210';
const SECRET_EMAIL = 'owner.secret@example.com';
const SECRET_ENC = 'v1.aaaa.bbbb.cccc';
const SECRET_HASH = 'f'.repeat(64);
const OWNER_FIELDS = ['ownerName', 'ownerPhone', 'ownerPhoneEnc', 'ownerPhoneHash', 'ownerEmail'];

/** A database record that wrongly still carries owner fields. The code must not let them out anyway. */
const leakyRecord = {
  propertyId: PROPERTY_ID,
  title: 'Modern house',
  category: 'RESIDENTIAL',
  subtype: 'INDEPENDENT_HOUSE',
  listingType: 'SALE',
  description: 'A well kept house near the main road.',
  price: 8500000,
  priceOnRequest: false,
  area: 1850,
  areaUnit: 'SQFT',
  bedrooms: 3,
  features: ['Parking'],
  state: 'Tamil Nadu',
  district: 'Coimbatore',
  city: 'Kovaipudur',
  address: '17 Jaya Enclave',
  landmark: 'Near the temple',
  images: [
    { path: `${WORKER}/abcd1234/123e4567-e89b-12d3-a456-426614174000.jpg`, publicUrl: 'https://cdn.example/properties/a.jpg', isCover: true },
    { path: 'only-private/photo.jpg' },
  ],
  status: 'APPROVED',
  isSold: false,
  ownerPhoneMasked: '******3210',
  hasOwnerContact: true,
  submittedBy: WORKER,
  rejectionReason: 'internal note',
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-02T00:00:00Z'),
  submittedAt: new Date('2026-01-02T00:00:00Z'),
  // The leak:
  ownerName: SECRET_NAME,
  ownerPhone: SECRET_PHONE,
  ownerPhoneEnc: SECRET_ENC,
  ownerPhoneHash: SECRET_HASH,
  ownerEmail: SECRET_EMAIL,
};

const SECRETS = [SECRET_NAME, SECRET_PHONE, SECRET_EMAIL, SECRET_ENC, SECRET_HASH];

type Chain = Record<'select' | 'sort' | 'skip' | 'limit' | 'lean', ReturnType<typeof vi.fn>>;

/** Stands in for a Mongoose query: .select().sort().skip().limit().lean() */
function chain(result: unknown): Chain {
  const q = {} as Chain;
  for (const m of ['select', 'sort', 'skip', 'limit'] as const) q[m] = vi.fn(() => q);
  q.lean = vi.fn(() => Promise.resolve(result));
  return q;
}

const selectedFields = (q: Chain) => String(q.select.mock.calls[0]?.[0] ?? '').split(/\s+/).filter(Boolean);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.connectDB.mockResolvedValue(undefined);
  mocks.signedUrlsFor.mockResolvedValue({});
  mocks.propertyAggregate.mockResolvedValue([]);
  mocks.propertyCount.mockResolvedValue(1);
  mocks.auditCreate.mockResolvedValue({});
  mocks.rateLimit.mockResolvedValue({ ok: true, retryAfter: 0 });
});

/* ====================== masking and encryption ====================== */

describe('the masked phone', () => {
  it('shows only the last 4 digits', () => {
    expect(maskPhone('9876543210')).toBe('******3210');
  });

  it('gives the same result however the number was typed', () => {
    expect(maskPhone('+91 98765 43210')).toBe('******3210');
    expect(maskPhone('09876543210')).toBe('******3210');
    expect(maskPhone('98765-43210')).toBe('******3210');
  });

  it('never leaks the first digits', () => {
    const masked = maskPhone('9876543210');
    expect(masked).toMatch(/^\*{6}\d{4}$/);
    expect(masked).not.toContain('98765');
  });

  it('hides everything when there is too little to mask safely', () => {
    expect(maskPhone('123')).toBe('******');
    expect(maskPhone('')).toBe('******');
    expect(maskPhone(undefined as unknown as string)).toBe('******');
  });
});

describe('the encrypted phone', () => {
  it('can be read back by the server', () => {
    expect(decrypt(encrypt(SECRET_PHONE))).toBe(SECRET_PHONE);
  });

  it('is not readable in the stored text', () => {
    const sealed = encrypt(SECRET_PHONE);
    expect(sealed).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(sealed).not.toContain(SECRET_PHONE);
  });

  it('gives a different text every time, even for the same number', () => {
    expect(encrypt(SECRET_PHONE)).not.toBe(encrypt(SECRET_PHONE));
  });

  it('notices when the stored text has been changed', () => {
    const [version, iv, tag, body] = encrypt(SECRET_PHONE).split('.');
    const changed = `${body[0] === 'A' ? 'B' : 'A'}${body.slice(1)}`;
    expect(() => decrypt([version, iv, tag, changed].join('.'))).toThrow('DECRYPT_FAILED');
  });

  it('refuses anything this server did not make', () => {
    for (const junk of ['', 'hello', '9876543210', 'v1.a.b', 'v2.a.b.c', 'v1.AAAA.BBBB.CCCC']) {
      expect(() => decrypt(junk), junk).toThrow('DECRYPT_FAILED');
    }
  });

  it('cannot be opened with a different key', async () => {
    const sealed = encrypt(SECRET_PHONE);
    const original = process.env.OWNER_DATA_ENCRYPTION_KEY;
    try {
      vi.resetModules();
      process.env.OWNER_DATA_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
      const other = await import('@/lib/crypto');
      expect(() => other.decrypt(sealed)).toThrow('DECRYPT_FAILED');
      // The searchable fingerprint is keyed too, so another key gives another fingerprint.
      expect(other.hashPhone(SECRET_PHONE)).not.toBe(hashPhone(SECRET_PHONE));
    } finally {
      process.env.OWNER_DATA_ENCRYPTION_KEY = original;
    }
  });

  it('refuses to work without a proper key', async () => {
    const original = process.env.OWNER_DATA_ENCRYPTION_KEY;
    try {
      for (const bad of ['', 'too-short']) {
        vi.resetModules();
        process.env.OWNER_DATA_ENCRYPTION_KEY = bad;
        const fresh = await import('@/lib/crypto');
        expect(() => fresh.encrypt('x')).toThrow(/32 random bytes/);
      }
    } finally {
      process.env.OWNER_DATA_ENCRYPTION_KEY = original;
    }
  });
});

describe('the searchable phone fingerprint', () => {
  it('is the same for the same number however it was typed', () => {
    expect(hashPhone('9876543210')).toBe(hashPhone('+91 98765 43210'));
    expect(hashPhone('9876543210')).toBe(hashPhone('09876543210'));
  });

  it('is different for a different number', () => {
    expect(hashPhone('9876543210')).not.toBe(hashPhone('9876543211'));
  });

  it('is 64 hex characters and does not contain the number', () => {
    const hash = hashPhone(SECRET_PHONE);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain(SECRET_PHONE);
  });
});

/* ====================== what a worker can load ====================== */

describe('worker queries never return owner details', () => {
  it('one property: asks only for safe fields and only for the worker\'s own record', async () => {
    const q = chain(leakyRecord);
    mocks.propertyFindOne.mockReturnValue(q);

    await getWorkerProperty(WORKER, PROPERTY_ID);

    const fields = selectedFields(q);
    expect(fields).toContain('ownerPhoneMasked');
    for (const owner of OWNER_FIELDS) expect(fields, `must not select ${owner}`).not.toContain(owner);

    const [filter] = mocks.propertyFindOne.mock.calls[0];
    expect(filter.propertyId).toBe(PROPERTY_ID);
    expect(String(filter.submittedBy)).toBe(WORKER);
  });

  it('one property: even if the record carried owner details, none come out', async () => {
    mocks.propertyFindOne.mockReturnValue(chain(leakyRecord));
    const result = await getWorkerProperty(WORKER, PROPERTY_ID);
    expect(result).not.toBeNull();

    const text = JSON.stringify(result);
    for (const secret of SECRETS) expect(text).not.toContain(secret);

    // The masked phone is the only owner detail a worker gets.
    expect(result?.ownerPhoneMasked).toBe('******3210');
    const ownerKeys = Object.keys(result ?? {}).filter((k) => k.toLowerCase().includes('owner'));
    expect(ownerKeys.sort()).toEqual(['hasOwnerContact', 'ownerPhoneMasked']);
  });

  it('another worker\'s record cannot be opened', async () => {
    mocks.propertyFindOne.mockReturnValue(chain(null));
    await expect(getWorkerProperty(OTHER_WORKER, PROPERTY_ID)).resolves.toBeNull();
    const [filter] = mocks.propertyFindOne.mock.calls[0];
    expect(String(filter.submittedBy)).toBe(OTHER_WORKER);
  });

  it('a broken property id never reaches the database', async () => {
    await expect(getWorkerProperty(WORKER, 'not-an-id')).resolves.toBeNull();
    expect(mocks.propertyFindOne).not.toHaveBeenCalled();
  });

  it('the list: only own records, only safe fields, nothing leaks', async () => {
    const q = chain([leakyRecord]);
    mocks.propertyFind.mockReturnValue(q);

    const result = await listWorkerProperties(WORKER, {});

    const fields = selectedFields(q);
    for (const owner of OWNER_FIELDS) expect(fields).not.toContain(owner);
    const [filter] = mocks.propertyFind.mock.calls[0];
    expect(String(filter.submittedBy)).toBe(WORKER);
    expect(filter.status).toEqual({ $ne: 'DRAFT' });

    const text = JSON.stringify(result);
    for (const secret of SECRETS) expect(text).not.toContain(secret);
    expect(Object.keys(result.items[0]).filter((k) => k.toLowerCase().includes('owner'))).toEqual(['ownerPhoneMasked']);
  });

  it('the drafts list: only own drafts, nothing leaks', async () => {
    const q = chain([{ ...leakyRecord, status: 'DRAFT' }]);
    mocks.propertyFind.mockReturnValue(q);

    const drafts = await listDrafts(WORKER);

    const [filter] = mocks.propertyFind.mock.calls[0];
    expect(String(filter.submittedBy)).toBe(WORKER);
    expect(filter.status).toBe('DRAFT');
    for (const owner of OWNER_FIELDS) expect(selectedFields(q)).not.toContain(owner);
    for (const secret of SECRETS) expect(JSON.stringify(drafts)).not.toContain(secret);
  });

  it('never reads the owner records at all', async () => {
    mocks.propertyFindOne.mockReturnValue(chain(leakyRecord));
    mocks.propertyFind.mockReturnValue(chain([leakyRecord]));
    await getWorkerProperty(WORKER, PROPERTY_ID);
    await listWorkerProperties(WORKER, {});
    await listDrafts(WORKER);
    expect(mocks.ownerFindOne).not.toHaveBeenCalled();
  });
});

/* ====================== what a visitor can load ====================== */

describe('public queries never return owner details', () => {
  const NEVER_PUBLIC = [...OWNER_FIELDS, 'ownerPhoneMasked', 'hasOwnerContact', 'address', 'submittedBy', 'reviewedBy', 'rejectionReason', 'correctionNote', 'soldBy', 'soldNote'];

  it('one property: only approved, active listings, and only allowed fields', async () => {
    const q = chain(leakyRecord);
    mocks.propertyFindOne.mockReturnValue(q);

    await getPublicProperty(PROPERTY_ID);

    const [filter] = mocks.propertyFindOne.mock.calls[0];
    expect(filter).toMatchObject({ propertyId: PROPERTY_ID, status: 'APPROVED', isActive: true });
    const fields = selectedFields(q);
    for (const field of NEVER_PUBLIC) expect(fields, `must not select ${field}`).not.toContain(field);
  });

  it('one property: nothing private comes out, even from a leaky record', async () => {
    mocks.propertyFindOne.mockReturnValue(chain(leakyRecord));
    const result = await getPublicProperty(PROPERTY_ID);
    expect(result).not.toBeNull();

    const text = JSON.stringify(result);
    for (const secret of [...SECRETS, '17 Jaya Enclave', 'internal note', '******3210']) expect(text).not.toContain(secret);
    for (const field of NEVER_PUBLIC) expect(Object.keys(result ?? {})).not.toContain(field);
  });

  it('photos: only the public copy is shown, never a private storage path', async () => {
    mocks.propertyFindOne.mockReturnValue(chain(leakyRecord));
    const result = await getPublicProperty(PROPERTY_ID);

    expect(result?.images).toEqual([{ url: 'https://cdn.example/properties/a.jpg', isCover: true }]);
    expect(JSON.stringify(result)).not.toContain('only-private');
    expect(JSON.stringify(result)).not.toContain(WORKER);
  });

  it('the list: only approved, active listings and nothing private', async () => {
    const q = chain([leakyRecord]);
    mocks.propertyFind.mockReturnValue(q);

    const result = await listPublicProperties({});

    const [filter] = mocks.propertyFind.mock.calls[0];
    expect(filter).toMatchObject({ status: 'APPROVED', isActive: true });
    for (const field of NEVER_PUBLIC) expect(selectedFields(q)).not.toContain(field);
    for (const secret of [...SECRETS, '17 Jaya Enclave']) expect(JSON.stringify(result)).not.toContain(secret);
  });

  it('never reads the owner records at all', async () => {
    mocks.propertyFindOne.mockReturnValue(chain(leakyRecord));
    mocks.propertyFind.mockReturnValue(chain([leakyRecord]));
    await getPublicProperty(PROPERTY_ID);
    await listPublicProperties({});
    expect(mocks.ownerFindOne).not.toHaveBeenCalled();
  });
});

/* ====================== the CEO's owner route: the only door ====================== */

describe('the CEO owner route', () => {
  const ceoUser = { id: CEO, name: 'Sreekumar', email: '', role: 'CEO', workerId: '', mustChangePassword: false };

  /** `role` is who is logged in. The route asks for the CEO, so any other role gets null (not allowed). */
  function loggedInAs(role: string | null) {
    mocks.requireApiRole.mockImplementation(async (wanted: string) => (role !== null && role === wanted ? { ...ceoUser, role } : null));
  }

  function withOwnerData() {
    mocks.propertyFindOne.mockReturnValue(chain({ _id: 'prop-1', source: 'worker' }));
    mocks.ownerFindOne.mockReturnValue(chain({ ownerName: SECRET_NAME, ownerPhoneEnc: encrypt(SECRET_PHONE), ownerEmail: SECRET_EMAIL }));
  }

  const call = (id = PROPERTY_ID) => getOwner(new Request(`http://localhost:3000/api/ceo/properties/${id}/owner`), { params: { id } });

  it('refuses a worker and does not touch the owner record', async () => {
    loggedInAs('WORKER');
    withOwnerData();
    const res = await call();
    expect(res.status).toBe(401);
    expect(mocks.ownerFindOne).not.toHaveBeenCalled();
    expect(mocks.auditCreate).not.toHaveBeenCalled();
    const text = await res.text();
    for (const secret of [SECRET_NAME, SECRET_PHONE, SECRET_EMAIL]) expect(text).not.toContain(secret);
  });

  it('refuses a customer and a visitor who is not logged in', async () => {
    withOwnerData();
    for (const role of ['CUSTOMER', null]) {
      loggedInAs(role);
      expect((await call()).status).toBe(401);
    }
    expect(mocks.ownerFindOne).not.toHaveBeenCalled();
  });

  it('shows the owner details to the CEO, never cached, and writes the view to the audit log', async () => {
    loggedInAs('CEO');
    withOwnerData();
    const res = await call();

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(await res.json()).toEqual({
      kind: 'worker',
      owner: { name: SECRET_NAME, phone: SECRET_PHONE, email: SECRET_EMAIL, phoneReadable: true },
    });
    expect(mocks.auditCreate).toHaveBeenCalledTimes(1);
    expect(mocks.auditCreate.mock.calls[0][0]).toMatchObject({ actorId: CEO, action: 'OWNER_CONTACT_VIEWED', entityType: 'Property', entityId: PROPERTY_ID });
  });

  it('if the view cannot be logged, NOTHING is shown', async () => {
    loggedInAs('CEO');
    withOwnerData();
    mocks.auditCreate.mockRejectedValue(new Error('db down'));
    const res = await call();

    expect(res.status).toBe(500);
    const text = await res.text();
    for (const secret of [SECRET_NAME, SECRET_PHONE, SECRET_EMAIL]) expect(text).not.toContain(secret);
  });

  it('a draft or unknown property gives 404 and the owner record is not read', async () => {
    loggedInAs('CEO');
    mocks.propertyFindOne.mockReturnValue(chain(null));
    expect((await call()).status).toBe(404);
    expect(mocks.ownerFindOne).not.toHaveBeenCalled();
  });

  it('a broken property id gives 404 without touching the database', async () => {
    loggedInAs('CEO');
    expect((await call('not-an-id')).status).toBe(404);
    expect(mocks.propertyFindOne).not.toHaveBeenCalled();
  });

  it('when no owner details were saved, nothing is logged and nothing is shown', async () => {
    loggedInAs('CEO');
    mocks.propertyFindOne.mockReturnValue(chain({ _id: 'prop-1', source: 'worker' }));
    mocks.ownerFindOne.mockReturnValue(chain(null));
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ kind: 'worker', owner: null });
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });

  it('an unreadable phone (for example the key was changed) is reported, not guessed', async () => {
    loggedInAs('CEO');
    mocks.propertyFindOne.mockReturnValue(chain({ _id: 'prop-1', source: 'customer' }));
    mocks.ownerFindOne.mockReturnValue(chain({ ownerName: SECRET_NAME, ownerPhoneEnc: 'v1.bad.bad.bad', ownerEmail: '' }));
    const body = await (await call()).json();
    expect(body.kind).toBe('customer');
    expect(body.owner).toMatchObject({ phone: '', phoneReadable: false });
  });

  it('viewing owner details in bulk is slowed down', async () => {
    loggedInAs('CEO');
    withOwnerData();
    mocks.rateLimit.mockResolvedValue({ ok: false, retryAfter: 30 });
    const res = await call();
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('30');
    expect(mocks.ownerFindOne).not.toHaveBeenCalled();
  });
});

/* ====================== the audit log keeps no phones or emails ====================== */

describe('the audit log', () => {
  it('replaces phones, emails and passwords with [hidden], at any depth', async () => {
    await audit({
      actorId: CEO,
      action: 'owner viewed',
      entityType: 'Property',
      entityId: PROPERTY_ID,
      details: {
        ownerPhone: SECRET_PHONE,
        contactEmail: SECRET_EMAIL,
        note: 'called the owner',
        nested: { password: 'hunter2', title: 'fine' },
        list: [{ token: 'abc', keep: 'yes' }],
      },
    });

    const saved = mocks.auditCreate.mock.calls[0][0];
    expect(saved.action).toBe('OWNER_VIEWED');
    expect(saved.details).toEqual({
      ownerPhone: '[hidden]',
      contactEmail: '[hidden]',
      note: 'called the owner',
      nested: { password: '[hidden]', title: 'fine' },
      list: [{ token: '[hidden]', keep: 'yes' }],
    });
    const text = JSON.stringify(saved);
    for (const secret of [SECRET_PHONE, SECRET_EMAIL, 'hunter2']) expect(text).not.toContain(secret);
  });

  it('refuses a line with no action, type or id', async () => {
    await expect(audit({ action: '', entityType: 'Property', entityId: 'x' })).rejects.toThrow(/AUDIT_INVALID/);
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });

  it('works for visitors who are not logged in (no actor)', async () => {
    await audit({ action: 'PROPERTY_SUBMITTED', entityType: 'Property', entityId: PROPERTY_ID });
    expect(mocks.auditCreate.mock.calls[0][0]).not.toHaveProperty('actorId');
  });
});

/* ====================== the data models ====================== */

describe('the data models', () => {
  let Property: { schema: { path(name: string): unknown } };
  let OwnerContact: { schema: { path(name: string): { options?: { select?: boolean } } | undefined } };

  beforeAll(async () => {
    // Build the models without connecting to any database.
    mongoose.set('autoIndex', false);
    mongoose.set('autoCreate', false);
    Property = (await vi.importActual<{ default: typeof Property }>('@/models/Property')).default;
    OwnerContact = (await vi.importActual<{ default: typeof OwnerContact }>('@/models/OwnerContact')).default;
  });

  it('the private owner fields are never returned by a normal query', () => {
    for (const field of ['ownerName', 'ownerPhoneEnc', 'ownerPhoneHash', 'ownerEmail']) {
      expect(OwnerContact.schema.path(field)?.options?.select, field).toBe(false);
    }
  });

  it('a property record has no place to store a real owner name, phone or email', () => {
    for (const field of ['ownerName', 'ownerPhone', 'ownerPhoneEnc', 'ownerPhoneHash', 'ownerEmail']) {
      expect(Property.schema.path(field), field).toBeUndefined();
    }
    // Only the masked phone and a yes/no flag exist.
    expect(Property.schema.path('ownerPhoneMasked')).toBeDefined();
    expect(Property.schema.path('hasOwnerContact')).toBeDefined();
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

describe('the code a worker or a visitor can reach', () => {
  it('never decrypts anything', () => {
    const folders = [
      'app/worker', 'app/api/worker', 'app/(public)', 'app/api/properties', 'app/api/enquiries', 'app/api/reviews',
      'app/api/locations', 'app/api/jv-leads', 'app/api/sale-requests', 'app/api/extra-service', 'components',
    ];
    const files = [
      ...folders.flatMap((f) => walk(path.join(SRC, f))),
      path.join(SRC, 'lib/worker-queries.ts'),
      path.join(SRC, 'lib/public-queries.ts'),
    ].filter((f) => existsSync(f) && /\.tsx?$/.test(f));

    expect(files.length).toBeGreaterThan(30);
    const offenders = files.filter((f) => /\bdecrypt\b/.test(readFileSync(f, 'utf8'))).map(rel);
    expect(offenders).toEqual([]);
  });
});