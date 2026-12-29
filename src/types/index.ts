export type Category = 'RESIDENTIAL' | 'COMMERCIAL' | 'INDUSTRIAL';
export type SortKey = 'newest' | 'price_asc' | 'price_desc' | 'area_desc';
export type Availability = 'all' | 'available' | 'sold';

/** Everything a visitor is allowed to see. Owner name, phone, full address and worker info are NEVER in here. */
export interface PublicProperty {
  propertyId: string;
  title: string;
  category: Category;
  subtype: string;
  listingType: 'SALE' | 'RENT';
  description: string;
  price: number | null;
  priceOnRequest: boolean;
  area: number | null;
  areaUnit: string;
  bedrooms: number | null;
  features: string[];
  state: string;
  district: string;
  city: string;
  landmark: string;
  images: { url: string; isCover: boolean }[];
  isSold: boolean;
  soldAt: string | null;
  createdAt: string;
}

export interface PublicBanner {
  id: string;
  imageUrl: string;
  headline: string;
  subheadline: string;
  buttonText: string;
  link: string;
}

export interface PublicExtraService {
  title: string;
  content: string;
  imageUrl: string;
  buttonText: string;
  url: string;
}

export interface PublicReview {
  id: string;
  name: string;
  location: string;
  rating: number;
  text: string;
  note: string;
}

export interface PropertyFilters {
  state?: string;
  district?: string;
  city?: string;
  category?: Category;
  subtype?: string;
  listingType?: 'SALE' | 'RENT';
  minPrice?: number;
  maxPrice?: number;
  minArea?: number;
  maxArea?: number;
  areaUnit?: string;
  bedrooms?: number;
  availability?: Availability;
  q?: string;
  sort?: SortKey;
  page?: number;
  pageSize?: number;
}

export interface PropertyListResult {
  items: PublicProperty[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface HomeData {
  banners: PublicBanner[];
  featured: PublicProperty[];
  stats: { available: number; sold: number };
  extraService: PublicExtraService | null;
  reviews: PublicReview[];
}