const trim = (n: number) => String(Math.round(n * 100) / 100);

/** Indian style: ₹85 Lakh, ₹1.25 Cr */
export function formatPrice(price: number | null | undefined, onRequest = false): string {
  if (onRequest || price == null || price <= 0) return 'Price on request';
  if (price >= 1e7) return `₹${trim(price / 1e7)} Cr`;
  if (price >= 1e5) return `₹${trim(price / 1e5)} Lakh`;
  return `₹${price.toLocaleString('en-IN')}`;
}

const AREA_UNITS: Record<string, string> = {
  SQFT: 'sq.ft',
  SQM: 'sq.m',
  CENT: 'cents',
  GROUND: 'grounds',
  ACRE: 'acres',
};

export const areaUnitLabel = (unit: string) => AREA_UNITS[unit] ?? unit.toLowerCase();

export function formatArea(area: number | null | undefined, unit: string): string {
  if (!area) return '';
  return `${area.toLocaleString('en-IN')} ${areaUnitLabel(unit)}`;
}

/** RESIDENTIAL -> Residential, INDEPENDENT_HOUSE -> Independent House */
export function labelize(value: string): string {
  return value
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** 9486122022 -> 94861 22022 */
export const formatPhone = (n: string) => `${n.slice(0, 5)} ${n.slice(5)}`;

/** Removes empty and repeated names: Chennai, Chennai, Tamil Nadu -> Chennai, Tamil Nadu */
export function uniqueJoin(parts: (string | undefined | null)[], sep = ', '): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const v = p?.trim();
    if (v && !seen.has(v.toLowerCase())) {
      seen.add(v.toLowerCase());
      out.push(v);
    }
  }
  return out.join(sep);
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export function timeAgo(iso: string): string {
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d} ${d === 1 ? 'day' : 'days'} ago`;
  return formatDate(iso);
}