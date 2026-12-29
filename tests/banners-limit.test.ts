import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PATCH, POST } from '@/app/api/ceo/banners/route';
import { MAX_BANNERS } from '@/lib/constants';
import { bannerActionSchema, cleanLink } from '@/lib/validators/banner';

/**
 * Proves the home page slider can never have more than 25 slides.
 *   - the 26th slide is refused, before its image is even uploaded
 *   - if two people add at the very same moment and the limit is crossed, the extra slide and its image are removed again
 *   - the list order can only be saved when it names every slide exactly once (a slide cannot be lost)
 *   - bad links such as javascript: addresses are refused
 */

const mocks = vi.hoisted(() => ({
  requireApiRole: vi.fn(),
  rateLimit: vi.fn(),
  audit: vi.fn(),
  connectDB: vi.fn(),
  revalidatePath: vi.fn(),
  uploadPublicImage: vi.fn(),
  removePublicImage: vi.fn(),
  countDocuments: vi.fn(),
  findOne: vi.fn(),
  find: vi.fn(),
  create: vi.fn(),
  deleteOne: vi.fn(),
  bulkWrite: vi.fn(),
}));

vi.mock('@/lib/rbac', () => ({ requireApiRole: mocks.requireApiRole }));
vi.mock('@/lib/rate-limit', () => ({ rateLimit: mocks.rateLimit }));
vi.mock('@/lib/audit', () => ({ audit: mocks.audit }));
vi.mock('@/lib/db', () => ({ connectDB: mocks.connectDB }));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('@/lib/images', () => ({
  MAX_PUBLIC_IMAGE_MB: 4,
  uploadPublicImage: mocks.uploadPublicImage,
  removePublicImage: mocks.removePublicImage,
}));
vi.mock('@/models/Banner', () => ({
  default: {
    countDocuments: mocks.countDocuments,
    findOne: mocks.findOne,
    find: mocks.find,
    create: mocks.create,
    deleteOne: mocks.deleteOne,
    bulkWrite: mocks.bulkWrite,
  },
}));

const CEO_ID = '64b7f0c2a1b2c3d4e5f60001';
const SLIDE = (n: number) => n.toString(16).padStart(24, '0');

type Chain = Record<'select' | 'sort' | 'lean', ReturnType<typeof vi.fn>>;
function chain(result: unknown): Chain {
  const q = {} as Chain;
  q.select = vi.fn(() => q);
  q.sort = vi.fn(() => q);
  q.lean = vi.fn(() => Promise.resolve(result));
  return q;
}

function loggedInAs(role: string | null) {
  mocks.requireApiRole.mockImplementation(async (wanted: string) =>
    role !== null && role === wanted ? { id: CEO_ID, name: 'Sreekumar', email: '', role, workerId: '', mustChangePassword: false } : null,
  );
}

/** A "new slide" form with a small picture. */
function addSlide(fields: Record<string, string> = {}, withImage = true) {
  const form = new FormData();
  if (withImage) form.append('image', new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'slide.jpg', { type: 'image/jpeg' }));
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return POST(new NextRequest('http://localhost:3000/api/ceo/banners', { method: 'POST', body: form }));
}

function patch(body: unknown) {
  return PATCH(
    new NextRequest('http://localhost:3000/api/ceo/banners', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  loggedInAs('CEO');
  mocks.connectDB.mockResolvedValue(undefined);
  mocks.rateLimit.mockResolvedValue({ ok: true, retryAfter: 0 });
  mocks.audit.mockResolvedValue(undefined);
  mocks.uploadPublicImage.mockResolvedValue({ url: 'https://cdn.example/banners/new.jpg', path: 'banners/new.jpg' });
  mocks.removePublicImage.mockResolvedValue(undefined);
  mocks.findOne.mockReturnValue(chain({ order: 24 }));
  mocks.create.mockResolvedValue({ _id: 'banner-new' });
  mocks.deleteOne.mockResolvedValue({});
  mocks.bulkWrite.mockResolvedValue({});
});

describe('the limit is 25', () => {
  it('is written down as 25', () => {
    expect(MAX_BANNERS).toBe(25);
  });

  it('the 25th slide is accepted', async () => {
    mocks.countDocuments.mockResolvedValueOnce(24).mockResolvedValueOnce(25);
    const res = await addSlide({ headline: 'Find your home' });

    expect(res.status).toBe(201);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.uploadPublicImage).toHaveBeenCalledTimes(1);
    const body = await res.json();
    expect(body.banner).toMatchObject({ id: 'banner-new', headline: 'Find your home', isActive: true, order: 25 });
  });

  it('the 26th slide is refused, and its image is never uploaded', async () => {
    mocks.countDocuments.mockResolvedValue(25);
    const res = await addSlide({ headline: 'One too many' });

    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain('25');
    expect(mocks.uploadPublicImage).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.removePublicImage).not.toHaveBeenCalled();
  });

  it('two people adding at once: the slide that crossed the limit is removed again, with its image', async () => {
    // Both checks saw 24, so both were allowed to start. After saving, the count is 26.
    mocks.countDocuments.mockResolvedValueOnce(24).mockResolvedValueOnce(26);
    const res = await addSlide({});

    expect(res.status).toBe(409);
    expect(mocks.deleteOne).toHaveBeenCalledWith({ _id: 'banner-new' });
    expect(mocks.removePublicImage).toHaveBeenCalledWith('banners/new.jpg');
    expect(mocks.audit).not.toHaveBeenCalled();
  });
});

describe('adding a slide: who and what is allowed', () => {
  it('only the CEO may add slides', async () => {
    for (const role of ['WORKER', 'CUSTOMER', null]) {
      loggedInAs(role);
      const res = await addSlide({});
      expect(res.status).toBe(401);
    }
    expect(mocks.countDocuments).not.toHaveBeenCalled();
    expect(mocks.uploadPublicImage).not.toHaveBeenCalled();
  });

  it('a slide needs an image', async () => {
    const res = await addSlide({ headline: 'No picture' }, false);
    expect(res.status).toBe(400);
    expect((await res.json()).fieldErrors).toHaveProperty('image');
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('a wrong kind of file is refused and nothing is saved', async () => {
    mocks.countDocuments.mockResolvedValue(3);
    mocks.uploadPublicImage.mockRejectedValue(new Error('IMAGE_TYPE'));
    const res = await addSlide({});
    expect(res.status).toBe(400);
    expect((await res.json()).fieldErrors.image).toMatch(/JPG, PNG or WebP/);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it.each(['javascript:alert(1)', '//evil.example', 'http://example.com', 'ftp://example.com', '/has space'])(
    'the button link "%s" is refused before the image is uploaded',
    async (link) => {
      mocks.countDocuments.mockResolvedValue(3);
      const res = await addSlide({ buttonText: 'Click', link });
      expect(res.status).toBe(400);
      expect((await res.json()).fieldErrors).toHaveProperty('link');
      expect(mocks.uploadPublicImage).not.toHaveBeenCalled();
    },
  );

  it('a link without a button text gets "Learn more"', async () => {
    mocks.countDocuments.mockResolvedValueOnce(3).mockResolvedValueOnce(4);
    const res = await addSlide({ link: '/buy' });
    expect(res.status).toBe(201);
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ link: '/buy', buttonText: 'Learn more' }));
  });
});

describe('saving the order of the slides', () => {
  const [A, B, C] = [SLIDE(1), SLIDE(2), SLIDE(3)];

  beforeEach(() => {
    mocks.find.mockReturnValue(chain([{ _id: { toString: () => A } }, { _id: { toString: () => B } }, { _id: { toString: () => C } }]));
  });

  it('accepts a list that names every slide exactly once', async () => {
    const res = await patch({ action: 'reorder', ids: [C, A, B] });

    expect(res.status).toBe(200);
    expect(mocks.bulkWrite).toHaveBeenCalledTimes(1);
    const ops = mocks.bulkWrite.mock.calls[0][0] as { updateOne: { filter: { _id: string }; update: { $set: { order: number } } } }[];
    expect(ops.map((o) => o.updateOne.filter._id)).toEqual([C, A, B]);
    expect(ops.map((o) => o.updateOne.update.$set.order)).toEqual([0, 1, 2]);
  });

  it.each([
    ['a slide is missing', [A, B]],
    ['a slide is listed twice', [A, A, B]],
    ['an unknown slide is added', [A, B, C, SLIDE(4)]],
    ['it is not a real slide id', [A, B, 'not-an-id']],
  ])('refuses the list when %s', async (_why, ids) => {
    const res = await patch({ action: 'reorder', ids });
    expect(res.status).toBe(400);
    expect(mocks.bulkWrite).not.toHaveBeenCalled();
  });

  it('only the CEO may change the order', async () => {
    loggedInAs('WORKER');
    expect((await patch({ action: 'reorder', ids: [A, B, C] })).status).toBe(401);
    expect(mocks.bulkWrite).not.toHaveBeenCalled();
  });
});

describe('the shared rules (lib/validators/banner.ts)', () => {
  it('a reorder list may hold 25 slides but not 26', () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => SLIDE(i + 1));
    expect(bannerActionSchema.safeParse({ action: 'reorder', ids: ids(25) }).success).toBe(true);
    const tooMany = bannerActionSchema.safeParse({ action: 'reorder', ids: ids(26) });
    expect(tooMany.success).toBe(false);
  });

  it('a reorder list cannot name a slide twice', () => {
    const result = bannerActionSchema.safeParse({ action: 'reorder', ids: [SLIDE(1), SLIDE(1)] });
    expect(result.success).toBe(false);
  });

  it('cleanLink: allows empty, a path on this site, or a full https address', () => {
    expect(cleanLink('')).toBe('');
    expect(cleanLink('   ')).toBe('');
    expect(cleanLink('/buy')).toBe('/buy');
    expect(cleanLink('/buy?category=COMMERCIAL')).toBe('/buy?category=COMMERCIAL');
    expect(cleanLink('https://example.com/offer')).toBe('https://example.com/offer');
  });

  it.each(['javascript:alert(1)', 'data:text/html,<b>x</b>', 'http://example.com', '//evil.example', 'buy', '/a b', 'https://user:pw@example.com', 'https://localhost'])(
    'cleanLink: refuses "%s"',
    (link) => {
      expect(cleanLink(link)).toBeNull();
    },
  );
});