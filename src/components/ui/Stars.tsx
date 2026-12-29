import { Star } from 'lucide-react';

interface Props {
  rating: number;
  size?: 'sm' | 'md' | 'lg';
}

export default function Stars({ rating, size = 'md' }: Props) {
  const px = size === 'sm' ? 'h-3.5 w-3.5' : size === 'lg' ? 'h-6 w-6' : 'h-4 w-4';
  const filled = Math.round(rating);

  return (
    <span role="img" aria-label={`${rating.toFixed(1)} out of 5 stars`} className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          aria-hidden="true"
          className={`${px} ${n <= filled ? 'fill-gold-500 text-gold-500' : 'fill-transparent text-navy-200'}`}
        />
      ))}
    </span>
  );
}