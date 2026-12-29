import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { cn } from '@/components/ui/button';

export type StatTone = 'gold' | 'green' | 'blue' | 'coral' | 'violet' | 'navy';

interface Props {
  label: string;
  value: number | string;
  /** Makes the whole card a link, for example /ceo/approvals. */
  href?: string;
  /** Small grey line under the number. */
  hint?: string;
  tone?: StatTone;
}

// Full class names are written out so Tailwind can see them.
const TONES: Record<StatTone, { bar: string; value: string; chip: string }> = {
  gold: { bar: 'bg-gold-500', value: 'text-gold-700', chip: 'bg-gold-100 text-gold-700' },
  green: { bar: 'bg-emerald-500', value: 'text-emerald-600', chip: 'bg-emerald-100 text-emerald-700' },
  blue: { bar: 'bg-blue-500', value: 'text-blue-600', chip: 'bg-blue-100 text-blue-700' },
  coral: { bar: 'bg-coral-500', value: 'text-coral-600', chip: 'bg-coral-500/10 text-coral-600' },
  violet: { bar: 'bg-violet-500', value: 'text-violet-600', chip: 'bg-violet-100 text-violet-700' },
  navy: { bar: 'bg-navy-900', value: 'text-navy-900', chip: 'bg-navy-50 text-navy-800' },
};

/** 1234 becomes 1,234 (Indian grouping). A broken number shows a dash, never "NaN". */
function display(value: number | string): string {
  if (typeof value === 'number') return Number.isFinite(value) ? value.toLocaleString('en-IN') : '-';
  return value;
}

export default function StatCard({ label, value, href, hint, tone = 'navy' }: Props) {
  const t = TONES[tone] ?? TONES.navy;

  const body = (
    <>
      <span className={cn('absolute inset-x-0 top-0 h-1', t.bar)} aria-hidden="true" />
      <p className="pr-8 text-xs font-semibold text-slate-500">{label}</p>
      <p className={cn('mt-2 font-display text-4xl font-semibold leading-none', t.value)}>{display(value)}</p>
      {hint ? <p className="mt-2 text-xs text-slate-500">{hint}</p> : null}
      {href ? (
        <span
          className={cn('absolute right-4 top-4 flex h-7 w-7 items-center justify-center rounded-full transition group-hover:scale-110', t.chip)}
          aria-hidden="true"
        >
          <ArrowUpRight className="h-4 w-4" />
        </span>
      ) : null}
    </>
  );

  const base = 'card relative block overflow-hidden px-5 pb-5 pt-6';

  if (href) {
    return (
      <Link href={href} className={cn(base, 'card-hover group')}>
        {body}
      </Link>
    );
  }
  return <div className={base}>{body}</div>;
}