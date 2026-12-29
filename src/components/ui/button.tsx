import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { clsx, type ClassValue } from 'clsx';
import { Loader2 } from 'lucide-react';
import { twMerge } from 'tailwind-merge';

/** Joins class names and lets the last one win when two clash (p-2 then p-4 gives p-4). */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// The coloured variants reuse the .btn-* classes from globals.css, so every button on the site looks the same.
export const buttonVariants = cva('', {
  variants: {
    variant: {
      primary: 'btn-primary',
      gold: 'btn-gold',
      outline: 'btn-outline',
      'outline-light': 'btn-outline-light',
      danger: 'btn-danger',
      ghost: 'btn text-navy-800 hover:bg-navy-50',
      link: 'inline-flex items-center gap-1 text-sm font-semibold text-navy-800 underline-offset-4 hover:underline',
    },
    size: {
      md: '',
      sm: 'btn-sm',
      lg: 'px-8 py-3.5 text-base',
      icon: 'h-10 w-10 p-0',
    },
  },
  defaultVariants: { variant: 'primary', size: 'md' },
});

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  /** Render the child (for example a Link) with the button styling instead of a <button>. */
  asChild?: boolean;
  /** Shows a spinner and blocks clicks while something is being saved. */
  loading?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, asChild = false, loading = false, disabled, children, type, ...props },
  ref,
) {
  const classes = cn(buttonVariants({ variant, size: variant === 'link' ? undefined : size }), className);

  if (asChild) {
    return (
      <Slot ref={ref} className={classes} {...props}>
        {children}
      </Slot>
    );
  }

  return (
    <button
      ref={ref}
      // "button" by default, so a button inside a form never submits it by accident.
      type={type ?? 'button'}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
      {children}
    </button>
  );
});

export { Button };