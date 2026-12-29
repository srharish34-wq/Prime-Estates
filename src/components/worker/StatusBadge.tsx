import type { PropertyStatus } from '@/types/worker';

const MAP: Record<PropertyStatus, { label: string; cls: string }> = {
  DRAFT: { label: 'Draft', cls: 'bg-slate-200 text-slate-700' },
  PENDING: { label: 'Pending review', cls: 'bg-gold-300 text-navy-950' },
  NEEDS_CORRECTION: { label: 'Needs correction', cls: 'bg-violet-500 text-white' },
  REJECTED: { label: 'Rejected', cls: 'bg-coral-500 text-white' },
  APPROVED: { label: 'Approved', cls: 'bg-emerald-500 text-white' },
};

export default function StatusBadge({ status, isSold = false }: { status: PropertyStatus; isSold?: boolean }) {
  const s = MAP[status] ?? MAP.PENDING;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className={`badge ${s.cls}`}>{s.label}</span>
      {isSold ? <span className="badge bg-coral-600 text-white">SOLD OUT</span> : null}
    </span>
  );
}