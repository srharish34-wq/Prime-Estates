import { NextRequest, NextResponse } from 'next/server';
import { audit } from '@/lib/audit';
import { CATEGORY_OPTIONS } from '@/lib/constants';
import { connectDB } from '@/lib/db';
import { rateLimit } from '@/lib/rate-limit';
import { requireApiRole } from '@/lib/rbac';
import Enquiry from '@/models/Enquiry';
import JvLead from '@/models/JvLead';
import Property from '@/models/Property';
import User from '@/models/User';

/**
 * CEO only. Read-only reports.
 *   GET ?range=7|30|90|all  (default 30)
 *       -> JSON { range, since, totals, workers, listings }
 *   GET ?format=csv&report=workers|listings|properties&range=...
 *       -> a CSV file download (opens in Excel)
 *
 * The CSV "properties" report holds the MASKED owner phone only. It never contains owner names
 * or full phone numbers. Every CSV download is written to the audit log first.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const DAY_MS = 86_400_000;
const IST_MS = 5.5 * 60 * 60 * 1000;
const MAX_ROWS = 5000;
const RANGES = ['7', '30', '90', 'all'];
const REPORTS = ['workers', 'listings', 'properties'];

type Id = { toString(): string };
const NO_CACHE = { 'Cache-Control': 'private, no-store, max-age=0' };

function fail(status: number, error: string, headers: Record<string, string> = {}) {
  return NextResponse.json({ error }, { status, headers: { ...NO_CACHE, ...headers } });
}

/** 2026-12-14 18:05 (India time) */
const istStamp = (d?: Date | string | null) =>
  d ? new Date(new Date(d).getTime() + IST_MS).toISOString().slice(0, 16).replace('T', ' ') : '';

const labelize = (v: string) => v.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/* ---------- CSV ---------- */
function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  // Stops spreadsheet formulas: worker-typed text such as "=HYPERLINK(...)" must stay plain text.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// The leading BOM makes Excel read Indian-language text correctly.
const toCsv = (header: string[], rows: unknown[][]) =>
  '\uFEFF' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

/* ---------- report builders ---------- */
async function workerReport(since: Date | null) {
  const rows = await Property.aggregate<{ _id: { w: Id; s: string }; n: number }>([
    {
      $match: {
        source: { $ne: 'customer' },
        submittedBy: { $ne: null },
        status: { $ne: 'DRAFT' },
        ...(since ? { submittedAt: { $gte: since } } : {}),
      },
    },
    { $group: { _id: { w: '$submittedBy', s: '$status' }, n: { $sum: 1 } } },
  ]);

  const perWorker = new Map<string, Record<string, number>>();
  for (const r of rows) {
    const key = r._id.w.toString();
    const row = perWorker.get(key) ?? {};
    row[r._id.s] = (row[r._id.s] ?? 0) + r.n;
    perWorker.set(key, row);
  }

  const people = perWorker.size
    ? await User.find({ _id: { $in: Array.from(perWorker.keys()) } }).select('name workerId').lean<{ _id: Id; name: string; workerId?: string }[]>()
    : [];
  const person = new Map(people.map((p) => [p._id.toString(), p]));

  return Array.from(perWorker.entries())
    .map(([id, s]) => {
      const approved = s.APPROVED ?? 0;
      const rejected = s.REJECTED ?? 0;
      const pending = s.PENDING ?? 0;
      const needsCorrection = s.NEEDS_CORRECTION ?? 0;
      return {
        id,
        name: person.get(id)?.name ?? 'Removed worker',
        workerId: person.get(id)?.workerId ?? '',
        submitted: approved + rejected + pending + needsCorrection,
        approved,
        rejected,
        pending,
        needsCorrection,
        approvalRate: approved + rejected > 0 ? Math.round((approved / (approved + rejected)) * 100) : null,
      };
    })
    .sort((a, b) => b.submitted - a.submitted);
}

async function listingReport() {
  const rows = await Property.aggregate<{ _id: { c: string; sold: boolean }; n: number }>([
    { $match: { status: 'APPROVED' } },
    { $group: { _id: { c: '$category', sold: { $ifNull: ['$isSold', false] } }, n: { $sum: 1 } } },
  ]);
  const by = new Map<string, { available: number; sold: number }>();
  for (const r of rows) {
    const row = by.get(r._id.c) ?? { available: 0, sold: 0 };
    if (r._id.sold) row.sold += r.n;
    else row.available += r.n;
    by.set(r._id.c, row);
  }
  return CATEGORY_OPTIONS.map((c) => {
    const r = by.get(c.value) ?? { available: 0, sold: 0 };
    return { category: c.value, label: c.label, available: r.available, sold: r.sold, total: r.available + r.sold };
  });
}

interface PropRow {
  propertyId: string;
  title: string;
  category: string;
  subtype?: string;
  state?: string;
  district?: string;
  city?: string;
  status: string;
  source?: string;
  isActive?: boolean;
  isSold?: boolean;
  price?: number | null;
  priceOnRequest?: boolean;
  ownerPhoneMasked?: string;
  submittedBy?: Id | null;
  submittedAt?: Date | null;
  createdAt: Date;
}

async function propertyRows(since: Date | null) {
  const rows = await Property.find({ status: { $ne: 'DRAFT' }, ...(since ? { createdAt: { $gte: since } } : {}) })
    .select('propertyId title category subtype state district city status source isActive isSold price priceOnRequest ownerPhoneMasked submittedBy submittedAt createdAt')
    .sort({ createdAt: -1 })
    .limit(MAX_ROWS)
    .lean<PropRow[]>();

  const ids = Array.from(new Set(rows.map((r) => r.submittedBy?.toString()).filter((v): v is string => !!v)));
  const people = ids.length ? await User.find({ _id: { $in: ids } }).select('name').lean<{ _id: Id; name: string }[]>() : [];
  const name = new Map(people.map((p) => [p._id.toString(), p.name]));
  return { rows, name };
}

/* ---------- GET ---------- */
export async function GET(req: NextRequest) {
  try {
    const ceo = await requireApiRole('CEO');
    if (!ceo) return fail(401, 'Please log in again.');

    const sp = req.nextUrl.searchParams;
    const range = (sp.get('range') ?? '30').trim();
    if (!RANGES.includes(range)) return fail(400, 'range must be 7, 30, 90 or all.');
    const format = (sp.get('format') ?? 'json').trim();
    if (format !== 'json' && format !== 'csv') return fail(400, 'format must be json or csv.');
    const report = (sp.get('report') ?? 'workers').trim();
    if (format === 'csv' && !REPORTS.includes(report)) return fail(400, 'report must be workers, listings or properties.');

    const since = range === 'all' ? null : new Date(Date.now() - Number(range) * DAY_MS);
    const isCsv = format === 'csv';

    // Downloads are limited more strictly than on-screen reports.
    const limit = isCsv ? await rateLimit(`ceo-report-export:${ceo.id}`, 20, 3600) : await rateLimit(`ceo-report:${ceo.id}`, 120, 60);
    if (!limit.ok) return fail(429, 'Too many requests. Please wait a while.', { 'Retry-After': String(limit.retryAfter) });

    await connectDB();

    /* ----- CSV ----- */
    if (isCsv) {
      let header: string[];
      let rows: unknown[][];

      if (report === 'workers') {
        const data = await workerReport(since);
        header = ['Worker', 'Worker ID', 'Submitted', 'Approved', 'Rejected', 'Pending', 'Needs correction', 'Approval rate (%)'];
        rows = data.map((w) => [w.name, w.workerId, w.submitted, w.approved, w.rejected, w.pending, w.needsCorrection, w.approvalRate ?? '']);
      } else if (report === 'listings') {
        const data = await listingReport();
        header = ['Category', 'Available', 'Sold out', 'Total'];
        rows = data.map((c) => [c.label, c.available, c.sold, c.total]);
      } else {
        const { rows: props, name } = await propertyRows(since);
        header = ['Property ID', 'Title', 'Category', 'Type', 'State', 'District', 'City', 'Status', 'Sold out', 'On website', 'Price (Rs.)', 'Price on request', 'Submitted by', 'Owner phone (masked)', 'Created'];
        rows = props.map((p) => [
          p.propertyId,
          p.title,
          labelize(p.category),
          labelize(p.subtype ?? ''),
          p.state ?? '',
          p.district ?? '',
          p.city ?? '',
          labelize(p.status),
          p.isSold ? 'Yes' : 'No',
          p.status === 'APPROVED' && p.isActive !== false ? 'Yes' : 'No',
          p.priceOnRequest ? '' : p.price ?? '',
          p.priceOnRequest ? 'Yes' : 'No',
          p.source === 'customer' ? 'Customer' : p.submittedBy ? name.get(p.submittedBy.toString()) ?? 'Worker' : 'Worker',
          p.ownerPhoneMasked ?? '',
          istStamp(p.createdAt),
        ]);
      }

      // Log the download BEFORE sending the file. If the log cannot be written, nothing is sent.
      await audit({ actorId: ceo.id, action: 'REPORT_EXPORTED', entityType: 'Report', entityId: report, details: { range, rows: rows.length } });

      const filename = `prime-estates-${report}-${range}-${istStamp(new Date()).slice(0, 10)}.csv`;
      return new NextResponse(toCsv(header, rows), {
        status: 200,
        headers: {
          ...NO_CACHE,
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    /* ----- JSON ----- */
    const createdFilter = since ? { createdAt: { $gte: since } } : {};
    const [workers, listings, saleRequests, enquiries, jvLeads] = await Promise.all([
      workerReport(since),
      listingReport(),
      Property.countDocuments({ source: 'customer', status: { $ne: 'DRAFT' }, ...createdFilter }),
      Enquiry.countDocuments(createdFilter),
      JvLead.countDocuments(createdFilter),
    ]);

    return NextResponse.json(
      {
        range,
        since: since ? since.toISOString() : null,
        totals: { workerSubmissions: workers.reduce((s, w) => s + w.submitted, 0), saleRequests, enquiries, jvLeads },
        workers,
        listings,
      },
      { headers: NO_CACHE },
    );
  } catch (err) {
    console.error('[api/ceo/reports] failed:', err);
    return fail(500, 'Could not build the report. Please try again.');
  }
}