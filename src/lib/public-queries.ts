import { connectDB } from '@/lib/db';
import Property from '@/models/Property';
import Banner from '@/models/Banner';
import ExtraService from '@/models/ExtraService';
import Review from '@/models/Review';
import { EXTRA_SERVICE_DEFAULT } from '@/lib/site-config';
import type {
  Category,
  HomeData,
  PropertyFilters,
  PropertyListResult,
  PublicBanner,
  PublicExtraService,
  PublicProperty,
  PublicReview,
  SortKey,
} from '@/types';

export type SearchParams = Record<string, string | string[] | undefined>;

/**
 * ALLOW-LIST of fields a visitor may receive.
 * Never add: address, submittedBy, owner fields, reviewedBy, rejectionReason.
 */
const PUBLIC_SELECT = [
  'propertyId', 'title', 'category', 'subtype', 'listingType', 'description',
  'price', 'priceOnRequest', 'area', 'areaUnit', 'bedrooms', 'features',
  'state', 'district', 'city', 'landmark', 'images', 'isSold', 'soldAt', 'createdAt',
].join(' ');

const LIVE = { status: 'APPROVED', isActive: true } as const;
const CATEGORIES = new Set(['RESIDENTIAL', 'COMMERCIAL', 'INDUSTRIAL']);
const SORTS = new Set(['newest', 'price_asc', 'price_desc', 'area_desc']);
const AVAILABILITY = new Set(['all', 'available', 'sold']);
const PROPERTY_ID = /^PE-\d{4}-\d{5}$/;

/* ---------- raw database shapes ---------- */
interface RawProperty {
  propertyId: string;
  title: string;
  category: Category;
  subtype?: string;
  listingType?: 'SALE' | 'RENT';
  description?: string;
  price?: number | null;
  priceOnRequest?: boolean;
  area?: number | null;
  areaUnit?: string;
  bedrooms?: number | null;
  features?: string[];
  state: string;
  district: string;
  city?: string;
  landmark?: string;
  images?: { publicUrl?: string; isCover?: boolean }[];
  isSold?: boolean;
  soldAt?: Date | null;
  createdAt: Date;
}
interface RawBanner {
  _id: { toString(): string };
  imageUrl?: string;
  headline?: string;
  subheadline?: string;
  buttonText?: string;
  link?: string;
}
interface RawExtra {
  title?: string;
  content?: string;
  imageUrl?: string;
  buttonText?: string;
  url?: string;
  isActive?: boolean;
}
interface RawReview {
  _id: { toString(): string };
  name: string;
  location?: string;
  rating?: number;
  text: string;
  note?: string;
}

/* ---------- helpers ---------- */
function toPublic(d: RawProperty): PublicProperty {
  const images = (d.images ?? [])
    .filter((i) => !!i.publicUrl)
    .map((i) => ({ url: i.publicUrl as string, isCover: !!i.isCover }))
    .sort((a, b) => Number(b.isCover) - Number(a.isCover));

  return {
    propertyId: d.propertyId,
    title: d.title,
    category: d.category,
    subtype: d.subtype ?? '',
    listingType: d.listingType ?? 'SALE',
    description: d.description ?? '',
    price: d.price ?? null,
    priceOnRequest: !!d.priceOnRequest,
    area: d.area ?? null,
    areaUnit: d.areaUnit ?? 'SQFT',
    bedrooms: d.bedrooms ?? null,
    features: d.features ?? [],
    state: d.state,
    district: d.district,
    city: d.city ?? '',
    landmark: d.landmark ?? '',
    images,
    isSold: !!d.isSold,
    soldAt: d.soldAt ? new Date(d.soldAt).toISOString() : null,
    createdAt: new Date(d.createdAt).toISOString(),
  };
}

async function safe<T>(label: string, work: Promise<T>, fallback: T): Promise<T> {
  try {
    return await work;
  } catch (err) {
    console.error(`[public-queries] ${label} failed:`, err);
    return fallback;
  }
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const clean = (v: string, max = 80) => v.trim().slice(0, max);
const num = (v: string) => {
  if (!v) return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

/* ---------- URL -> filters (validated, safe) ---------- */
export function parsePropertyFilters(sp: SearchParams): PropertyFilters {
  const f: PropertyFilters = {};

  const state = clean(first(sp.state));
  const district = clean(first(sp.district));
  const city = clean(first(sp.city));
  const subtype = clean(first(sp.subtype));
  const q = clean(first(sp.q), 60);
  if (state) f.state = state;
  if (district) f.district = district;
  if (city) f.city = city;
  if (subtype) f.subtype = subtype;
  if (q) f.q = q;

  const category = first(sp.category).toUpperCase();
  if (CATEGORIES.has(category)) f.category = category as Category;

  const listing = first(sp.listingType).toUpperCase();
  if (listing === 'SALE' || listing === 'RENT') f.listingType = listing;

  const availability = first(sp.availability);
  if (AVAILABILITY.has(availability)) f.availability = availability as PropertyFilters['availability'];

  const sort = first(sp.sort);
  if (SORTS.has(sort)) f.sort = sort as SortKey;

  const minPrice = num(first(sp.minPrice));
  const maxPrice = num(first(sp.maxPrice));
  const minArea = num(first(sp.minArea));
  const maxArea = num(first(sp.maxArea));
  const bedrooms = num(first(sp.bedrooms));
  if (minPrice !== undefined) f.minPrice = minPrice;
  if (maxPrice !== undefined) f.maxPrice = maxPrice;
  if (minArea !== undefined) f.minArea = minArea;
  if (maxArea !== undefined) f.maxArea = maxArea;
  if (bedrooms !== undefined) f.bedrooms = Math.floor(bedrooms);

  const areaUnit = clean(first(sp.areaUnit), 10).toUpperCase();
  if (areaUnit) f.areaUnit = areaUnit;

  f.page = Math.min(500, Math.max(1, Math.floor(num(first(sp.page)) ?? 1)));
  return f;
}

/** True when the visitor has applied any filter (page and sort do not count). */
export function hasActiveFilters(f: PropertyFilters): boolean {
  return Object.entries(f).some(([k, v]) => !['page', 'pageSize', 'sort'].includes(k) && v !== undefined);
}

/* ---------- property list ---------- */
function buildQuery(f: PropertyFilters) {
  const query: Record<string, any> = { ...LIVE };

  if (f.state) query.state = f.state;
  if (f.district) query.district = f.district;
  if (f.city) query.city = f.city;
  if (f.category) query.category = f.category;
  if (f.subtype) query.subtype = f.subtype;
  if (f.listingType) query.listingType = f.listingType;
  if (f.bedrooms !== undefined) query.bedrooms = { $gte: f.bedrooms };

  if (f.minPrice !== undefined || f.maxPrice !== undefined) {
    query.price = {
      ...(f.minPrice !== undefined ? { $gte: f.minPrice } : {}),
      ...(f.maxPrice !== undefined ? { $lte: f.maxPrice } : {}),
    };
  }
  if (f.minArea !== undefined || f.maxArea !== undefined) {
    query.area = {
      ...(f.minArea !== undefined ? { $gte: f.minArea } : {}),
      ...(f.maxArea !== undefined ? { $lte: f.maxArea } : {}),
    };
    if (f.areaUnit) query.areaUnit = f.areaUnit;
  }

  if (f.availability === 'available') query.isSold = { $ne: true };
  if (f.availability === 'sold') query.isSold = true;

  if (f.q) {
    const rx = new RegExp(escapeRegex(f.q), 'i');
    query.$or = [{ title: rx }, { city: rx }, { district: rx }, { propertyId: rx }];
  }
  return query;
}

// Available properties always come before sold ones.
function sortFor(sort: SortKey | undefined): Record<string, 1 | -1> {
  switch (sort) {
    case 'price_asc':
      return { isSold: 1, priceOnRequest: 1, price: 1, createdAt: -1 };
    case 'price_desc':
      return { isSold: 1, priceOnRequest: 1, price: -1, createdAt: -1 };
    case 'area_desc':
      return { isSold: 1, area: -1, createdAt: -1 };
    default:
      return { isSold: 1, createdAt: -1 };
  }
}

export async function listPublicProperties(f: PropertyFilters): Promise<PropertyListResult> {
  await connectDB();
  const pageSize = f.pageSize ?? 12;
  const page = Math.min(500, Math.max(1, f.page ?? 1));
  const query = buildQuery(f);

  const [docs, total] = await Promise.all([
    Property.find(query)
      .select(PUBLIC_SELECT)
      .sort(sortFor(f.sort))
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean<RawProperty[]>(),
    Property.countDocuments(query),
  ]);

  return {
    items: docs.map(toPublic),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/* ---------- single property ---------- */
export async function getPublicProperty(rawId: string): Promise<PublicProperty | null> {
  let decoded: string;

  try {
    decoded = decodeURIComponent(rawId);
  } catch {
    return null;
  }

  const propertyId = decoded.trim().toUpperCase();
  if (!PROPERTY_ID.test(propertyId)) return null;

  await connectDB();
  const doc = await Property.findOne({ ...LIVE, propertyId })
    .select(PUBLIC_SELECT)
    .lean<RawProperty | null>();

  return doc ? toPublic(doc) : null;
}

export async function getRelatedProperties(p: PublicProperty, limit = 4): Promise<PublicProperty[]> {
  return safe(
    'related',
    (async () => {
      await connectDB();
      const docs = await Property.find({
        ...LIVE,
        propertyId: { $ne: p.propertyId },
        category: p.category,
        $or: [{ city: p.city }, { district: p.district }],
      })
        .select(PUBLIC_SELECT)
        .sort({ isSold: 1, createdAt: -1 })
        .limit(limit)
        .lean<RawProperty[]>();
      return docs.map(toPublic);
    })(),
    [],
  );
}

/* ---------- home page ---------- */
async function loadBanners(): Promise<PublicBanner[]> {
  await connectDB();
  const docs = await Banner.find({ isActive: true })
    .sort({ order: 1, createdAt: 1 })
    .limit(25)
    .lean<RawBanner[]>();
  return docs
    .filter((b) => !!b.imageUrl)
    .map((b) => ({
      id: b._id.toString(),
      imageUrl: b.imageUrl as string,
      headline: b.headline ?? '',
      subheadline: b.subheadline ?? '',
      buttonText: b.buttonText ?? '',
      link: b.link ?? '',
    }));
}

async function loadFeatured(): Promise<PublicProperty[]> {
  await connectDB();
  const docs = await Property.find({ ...LIVE, isSold: { $ne: true } })
    .select(PUBLIC_SELECT)
    .sort({ createdAt: -1 })
    .limit(8)
    .lean<RawProperty[]>();
  return docs.map(toPublic);
}

async function loadExtraService(): Promise<PublicExtraService | null> {
  await connectDB();
  const doc = await ExtraService.findOne().lean<RawExtra | null>();
  const isActive = doc ? doc.isActive !== false : EXTRA_SERVICE_DEFAULT.isActive;
  if (!isActive) return null;
  return {
    title: doc?.title || EXTRA_SERVICE_DEFAULT.title,
    content: doc?.content || EXTRA_SERVICE_DEFAULT.content,
    imageUrl: doc?.imageUrl ?? '',
    buttonText: doc?.buttonText || EXTRA_SERVICE_DEFAULT.buttonText,
    url: doc?.url || EXTRA_SERVICE_DEFAULT.url,
  };
}

async function loadReviews(): Promise<PublicReview[]> {
  await connectDB();
  const docs = await Review.find({ isApproved: true })
    .select('name location rating text note')
    .sort({ createdAt: -1 })
    .limit(9)
    .lean<RawReview[]>();
  return docs.map((r) => ({
    id: r._id.toString(),
    name: r.name,
    location: r.location ?? '',
    rating: Math.min(5, Math.max(1, Math.round(r.rating ?? 5))),
    text: r.text,
    note: r.note ?? '',
  }));
}

async function countProperties(sold: boolean): Promise<number> {
  await connectDB();
  return Property.countDocuments({ ...LIVE, isSold: sold ? true : { $ne: true } });
}

export async function getHomeData(): Promise<HomeData> {
  const [banners, featured, available, sold, extraService, reviews] = await Promise.all([
    safe('banners', loadBanners(), []),
    safe('featured', loadFeatured(), []),
    safe('available count', countProperties(false), 0),
    safe('sold count', countProperties(true), 0),
    safe('extra service', loadExtraService(), null),
    safe('reviews', loadReviews(), []),
  ]);
  return { banners, featured, stats: { available, sold }, extraService, reviews };
}

export interface ReviewSummary {
  average: number;
  total: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

export async function getReviewsPage(): Promise<{ reviews: PublicReview[]; summary: ReviewSummary }> {
  const empty = {
    reviews: [] as PublicReview[],
    summary: { average: 0, total: 0, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } } as ReviewSummary,
  };

  return safe(
    'reviews page',
    (async () => {
      await connectDB();
      const docs = await Review.find({ isApproved: true })
        .select('name location rating text note')
        .sort({ createdAt: -1 })
        .limit(200)
        .lean<RawReview[]>();

      const distribution: ReviewSummary['distribution'] = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      let sum = 0;

      const reviews: PublicReview[] = docs.map((r) => {
        const rating = Math.min(5, Math.max(1, Math.round(r.rating ?? 5))) as 1 | 2 | 3 | 4 | 5;
        distribution[rating] += 1;
        sum += rating;
        return {
          id: r._id.toString(),
          name: r.name,
          location: r.location ?? '',
          rating,
          text: r.text,
          note: r.note ?? '',
        };
      });

      return {
        reviews,
        summary: {
          average: reviews.length ? Math.round((sum / reviews.length) * 10) / 10 : 0,
          total: reviews.length,
          distribution,
        },
      };
    })(),
    empty,
  );
}