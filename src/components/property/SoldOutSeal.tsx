interface Props {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZES = {
  sm: 'border-2 px-2 py-0.5 text-[10px] tracking-[0.15em]',
  md: 'border-[3px] px-4 py-1.5 text-lg tracking-[0.2em]',
  lg: 'border-4 px-6 py-2 text-3xl tracking-[0.2em]',
};

export default function SoldOutSeal({ size = 'md', className = '' }: Props) {
  return (
    <div
      role="img"
      aria-label="Sold out"
      className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-navy-950/30 ${className}`}
    >
      {/* The stamp animation (tailwind "stamp") already rotates the seal by -18 degrees. */}
      <span
        className={`animate-stamp select-none rounded-md border-coral-600 bg-white/90 font-black uppercase text-coral-600 shadow-premium ${SIZES[size]}`}
      >
        Sold out
      </span>
    </div>
  );
}