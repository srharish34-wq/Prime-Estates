import type { Category } from '@/types';

export type PropertyStatus = 'DRAFT' | 'PENDING' | 'NEEDS_CORRECTION' | 'REJECTED' | 'APPROVED';

/** What a worker may see about their own record. Owner name and full phone are NEVER included. */
export interface WorkerPropertySummary {
  propertyId: string;
  title: string;
  category: Category;
  subtype: string;
  state: string;
  district: string;
  city: string;
  status: PropertyStatus;
  isSold: boolean;
  /** Pre-masked on the server, for example ******4321 */
  ownerPhoneMasked: string;
  /** CEO rejection reason or correction note */
  feedback: string;
  coverUrl: string | null;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
}

export interface WorkerPropertyDetail extends WorkerPropertySummary {
  listingType: 'SALE' | 'RENT';
  description: string;
  price: number | null;
  priceOnRequest: boolean;
  area: number | null;
  areaUnit: string;
  bedrooms: number | null;
  features: string[];
  address: string;
  landmark: string;
  hasOwnerContact: boolean;
  images: { path: string; url: string }[];
  reviewedAt: string | null;
  soldAt: string | null;
}

export interface WorkerNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  link: string;
  isRead: boolean;
  createdAt: string;
}

export interface WorkerDashboardData {
  counts: Record<PropertyStatus, number>;
  submittedToday: number;
  recent: WorkerPropertySummary[];
  unread: number;
}

export interface WorkerListResult {
  items: WorkerPropertySummary[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: Record<PropertyStatus, number>;
}