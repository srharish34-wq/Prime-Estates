import { Types } from 'mongoose';
import { connectDB } from '@/lib/db';
import Property from '@/models/Property';
import Notification from '@/models/Notification';
import { signedUrlsFor } from '@/lib/supabase';
import { PROPERTY_STATUSES } from '@/lib/constants';
import type { Category } from '@/types';
import type {
  PropertyStatus,
  WorkerDashboardData,
  WorkerListResult,
  WorkerNotification,
  WorkerPropertyDetail,
  WorkerPropertySummary,
} from '@/types/worker';

/**
 * ALLOW-LIST for workers. Owner name and the real phone number live in a separate
 * collection and are never selected here. Only the pre-masked phone is read.
 */
const WORKER_SELECT = [
  'propertyId', 'title', 'category', 'subtype', 'listingType', 'description', 'price', 'priceOnRequest',
  'area', 'areaUnit', 'bedrooms', 'features', 'state', 'district', 'city', 'address', 'landmark', 'images',
  'status', 'rejectionReason', 'correctionNote', 'isSold', 'soldAt', 'ownerPhoneMasked', 'hasOwnerContact',
  'createdAt', 'updatedAt', 'submittedAt', 'reviewedAt',
].join(' ');

const PROPERTY_ID = /^PE-\d{4}-\d{5}$/;
const STATUS_SET = new Set<string>(PROPERTY_STATUSES);

interface RawImage {
  path?: string;
  isCover?: boolean;
}
interface RawWorkerProperty {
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
  address?: string;
  landmark?: string;
  images?: RawImage[];
  status: PropertyStatus;
  rejectionReason?: string;
  correctionNote?: string;
  isSold?: boolean;
  soldAt?: Date | null;
  ownerPhoneMasked?: string;
  hasOwnerContact?: boolean;
  createdAt: Date;
  updatedAt: Date;
  submittedAt?: Date | null;
  reviewedAt?: Date | null;
}
interface RawNotification {
  _id: { toString(): string };
  type?: string;
  title?: string;
  message?: string;
  link?: string;
  isRead?: boolean;
  createdAt: Date;
}

const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : null);
const oid = (id: string) => new Types.ObjectId(id);
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Start of "today" in India time, so the daily count resets at midnight IST. */
export function startOfTodayIST(now = new Date()): Date {
  const IST = 5.5 * 60 * 60 * 1000;
  const shifted = new Date(now.getTime() + IST);
  shifted.setUTCHours(0, 0, 0, 0);
  return new Date(shifted.getTime() - IST);
}

const coverPath = (d: RawWorkerProperty) => d.images?.find((i) => i.isCover && i.path)?.path ?? d.images?.find((i) => i.path)?.path;

function feedbackFor(d: RawWorkerProperty): string {
  if (d.status === 'REJECTED') return d.rejectionReason ?? '';
  if (d.status === 'NEEDS_CORRECTION') return d.correctionNote ?? '';
  return '';
}

function toSummary(d: RawWorkerProperty, urls: Record<string, string>): WorkerPropertySummary {
  const cover = coverPath(d);
  return {
    propertyId: d.propertyId,
    title: d.title,
    category: d.category,
    subtype: d.subtype ?? '',
    state: d.state,
    district: d.district,
    city: d.city ?? '',
    status: d.status,
    isSold: !!d.isSold,
    ownerPhoneMasked: d.ownerPhoneMasked ?? '',
    feedback: feedbackFor(d),
    coverUrl: cover ? urls[cover] ?? null : null,
    createdAt: new Date(d.createdAt).toISOString(),
    updatedAt: new Date(d.updatedAt).toISOString(),
    submittedAt: iso(d.submittedAt),
  };
}

async function withCovers(docs: RawWorkerProperty[]): Promise<WorkerPropertySummary[]> {
  const paths = docs.map(coverPath).filter((p): p is string => !!p);
  const urls = await signedUrlsFor(paths);
  return docs.map((d) => toSummary(d, urls));
}

export async function getStatusCounts(userId: string): Promise<Record<PropertyStatus, number>> {
  await connectDB();
  const counts: Record<PropertyStatus, number> = { DRAFT: 0, PENDING: 0, NEEDS_CORRECTION: 0, REJECTED: 0, APPROVED: 0 };
  const rows = await Property.aggregate<{ _id: PropertyStatus; n: number }>([
    { $match: { submittedBy: oid(userId) } },
    { $group: { _id: '$status', n: { $sum: 1 } } },
  ]);
  for (const r of rows) if (r._id in counts) counts[r._id] = r.n;
  return counts;
}

export async function countUnreadNotifications(userId: string): Promise<number> {
  try {
    await connectDB();
    return await Notification.countDocuments({ userId: oid(userId), isRead: { $ne: true } });
  } catch (err) {
    console.error('[worker-queries] unread count failed:', err);
    return 0;
  }
}

export async function getWorkerDashboard(userId: string): Promise<WorkerDashboardData> {
  await connectDB();
  const [counts, submittedToday, recentDocs, unread] = await Promise.all([
    getStatusCounts(userId),
    Property.countDocuments({ submittedBy: oid(userId), status: { $ne: 'DRAFT' }, submittedAt: { $gte: startOfTodayIST() } }),
    Property.find({ submittedBy: oid(userId), status: { $ne: 'DRAFT' } })
      .select(WORKER_SELECT)
      .sort({ updatedAt: -1 })
      .limit(6)
      .lean<RawWorkerProperty[]>(),
    countUnreadNotifications(userId),
  ]);
  return { counts, submittedToday, recent: await withCovers(recentDocs), unread };
}

export async function listWorkerProperties(
  userId: string,
  opts: { status?: string; q?: string; page?: number; pageSize?: number },
): Promise<WorkerListResult> {
  await connectDB();
  const pageSize = opts.pageSize ?? 20;
  const page = Math.min(500, Math.max(1, opts.page ?? 1));

  const filter: Record<string, unknown> = { submittedBy: oid(userId) };
  // "All" means everything that has been submitted. Drafts have their own page.
  filter.status = opts.status && STATUS_SET.has(opts.status) ? opts.status : { $ne: 'DRAFT' };
  if (opts.q?.trim()) {
    const rx = new RegExp(escapeRegex(opts.q.trim().slice(0, 60)), 'i');
    filter.$or = [{ propertyId: rx }, { title: rx }, { city: rx }];
  }

  const [docs, total, counts] = await Promise.all([
    Property.find(filter)
      .select(WORKER_SELECT)
      .sort({ updatedAt: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean<RawWorkerProperty[]>(),
    Property.countDocuments(filter),
    getStatusCounts(userId),
  ]);

  return {
    items: await withCovers(docs),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    counts,
  };
}

export async function listDrafts(userId: string): Promise<WorkerPropertySummary[]> {
  await connectDB();
  const docs = await Property.find({ submittedBy: oid(userId), status: 'DRAFT' })
    .select(WORKER_SELECT)
    .sort({ updatedAt: -1 })
    .limit(200)
    .lean<RawWorkerProperty[]>();
  return withCovers(docs);
}

export async function getWorkerProperty(userId: string, rawId: string): Promise<WorkerPropertyDetail | null> {
 let decoded: string;

try {
  decoded = decodeURIComponent(rawId);
} catch {
  return null;
}

const propertyId = decoded.trim().toUpperCase();
  if (!PROPERTY_ID.test(propertyId)) return null;

  await connectDB();
  // submittedBy in the filter means a worker can never open someone else's record.
  const d = await Property.findOne({ propertyId, submittedBy: oid(userId) })
    .select(WORKER_SELECT)
    .lean<RawWorkerProperty | null>();
  if (!d) return null;

  const paths = (d.images ?? []).map((i) => i.path).filter((p): p is string => !!p);
  const urls = await signedUrlsFor(paths);
  const ordered = [...(d.images ?? [])].filter((i) => !!i.path).sort((a, b) => Number(!!b.isCover) - Number(!!a.isCover));

  return {
    ...toSummary(d, urls),
    listingType: d.listingType ?? 'SALE',
    description: d.description ?? '',
    price: d.price ?? null,
    priceOnRequest: !!d.priceOnRequest,
    area: d.area ?? null,
    areaUnit: d.areaUnit ?? 'SQFT',
    bedrooms: d.bedrooms ?? null,
    features: d.features ?? [],
    address: d.address ?? '',
    landmark: d.landmark ?? '',
    hasOwnerContact: !!d.hasOwnerContact,
    images: ordered.map((i) => ({ path: i.path as string, url: urls[i.path as string] ?? '' })),
    reviewedAt: iso(d.reviewedAt),
    soldAt: iso(d.soldAt),
  };
}

export async function listNotifications(userId: string): Promise<WorkerNotification[]> {
  await connectDB();
  const docs = await Notification.find({ userId: oid(userId) })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean<RawNotification[]>();
  return docs.map((n) => ({
    id: n._id.toString(),
    type: n.type ?? 'GENERAL',
    title: n.title ?? '',
    message: n.message ?? '',
    link: n.link ?? '',
    isRead: !!n.isRead,
    createdAt: new Date(n.createdAt).toISOString(),
  }));
}