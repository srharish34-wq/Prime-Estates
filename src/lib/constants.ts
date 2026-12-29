export type CategoryKey = 'RESIDENTIAL' | 'COMMERCIAL' | 'INDUSTRIAL';

export const CATEGORY_OPTIONS: { value: CategoryKey; label: string }[] = [
  { value: 'RESIDENTIAL', label: 'Residential' },
  { value: 'COMMERCIAL', label: 'Commercial' },
  { value: 'INDUSTRIAL', label: 'Industrial' },
];

export const CATEGORY_KEYS: readonly string[] = CATEGORY_OPTIONS.map((c) => c.value);

// Values are written so format.ts labelize() shows them nicely (INDEPENDENT_HOUSE -> Independent House).
export const SUBTYPES: Record<CategoryKey, { value: string; label: string }[]> = {
  RESIDENTIAL: [
    { value: 'APARTMENT', label: 'Apartment / Flat' },
    { value: 'INDEPENDENT_HOUSE', label: 'Independent House' },
    { value: 'VILLA', label: 'Villa' },
    { value: 'RESIDENTIAL_PLOT', label: 'Plot / Residential Land' },
    { value: 'FARMHOUSE', label: 'Farmhouse' },
    { value: 'PAYING_GUEST', label: 'PG / Rental' },
  ],
  COMMERCIAL: [
    { value: 'OFFICE_SPACE', label: 'Office Space' },
    { value: 'SHOP', label: 'Shop / Retail' },
    { value: 'SHOWROOM', label: 'Showroom' },
    { value: 'COMMERCIAL_BUILDING', label: 'Commercial Building' },
    { value: 'WAREHOUSE', label: 'Warehouse' },
    { value: 'HOTEL', label: 'Hospitality / Hotel' },
    { value: 'COMMERCIAL_LAND', label: 'Commercial Land' },
  ],
  INDUSTRIAL: [
    { value: 'INDUSTRIAL_LAND', label: 'Industrial Land' },
    { value: 'FACTORY', label: 'Factory' },
    { value: 'MANUFACTURING_UNIT', label: 'Manufacturing Unit' },
    { value: 'INDUSTRIAL_SHED', label: 'Industrial Shed' },
    { value: 'LOGISTICS_PARK', label: 'Logistics / Warehouse' },
    { value: 'INDUSTRIAL_BUILDING', label: 'Industrial Building' },
  ],
};

export const AREA_UNIT_OPTIONS = [
  { value: 'SQFT', label: 'Sq.ft' },
  { value: 'SQM', label: 'Sq.m' },
  { value: 'CENT', label: 'Cents' },
  { value: 'GROUND', label: 'Grounds' },
  { value: 'ACRE', label: 'Acres' },
];

export const AREA_UNIT_VALUES: readonly string[] = AREA_UNIT_OPTIONS.map((u) => u.value);

export const LISTING_TYPES = ['SALE', 'RENT'] as const;

export const FEATURE_SUGGESTIONS: Record<CategoryKey, string[]> = {
  RESIDENTIAL: ['Parking', 'Garden', 'Gated community', 'Water supply', 'Power backup', 'Lift', '24x7 security', 'Corner site', 'Vastu compliant'],
  COMMERCIAL: ['Main road frontage', 'Parking', 'Lift', 'Power backup', 'Air conditioning', 'CCTV', 'Fire safety', 'Corner building'],
  INDUSTRIAL: ['Three-phase power', 'Truck access', 'Water supply', 'Compound wall', 'Loading dock', 'Near highway', 'Drainage', 'Fire safety'],
};

export const hasBedrooms = (category: string, subtype: string) =>
  category === 'RESIDENTIAL' && subtype !== 'RESIDENTIAL_PLOT';

/* ---------- Worker rules ---------- */
export const DAILY_TARGET = 100; // a target, not a hard limit
export const MAX_IMAGES = 15;
export const MAX_FEATURES = 12;
export const MAX_ORIGINAL_IMAGE_MB = 25; // phone photos are compressed in the browser first
export const MAX_UPLOAD_MB = 4; // size after compression (hosting limit is 4.5 MB per request)

/* ---------- Website rules ---------- */
export const MAX_BANNERS = 25; // slides in the home page slider

/**
 * The shape of a Property ID: PE-2026-00124 (year, then 5 digits).
 * If you ever change the number of digits, change it here AND in lib/property-id.ts.
 */
export const PROPERTY_ID_REGEX = /^PE-\d{4}-\d{5}$/;

export const PROPERTY_STATUSES = ['DRAFT', 'PENDING', 'NEEDS_CORRECTION', 'REJECTED', 'APPROVED'] as const;
// A worker can change a record only while it is a draft or the CEO asked for a correction.
export const EDITABLE_STATUSES: readonly string[] = ['DRAFT', 'NEEDS_CORRECTION'];