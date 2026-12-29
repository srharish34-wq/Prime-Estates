import * as React from 'react';
import { cn } from '@/components/ui/button';

const INVALID = 'border-coral-500 focus:border-coral-500 focus:ring-coral-500/30';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** Turns the border red and tells screen readers the value is wrong. */
  invalid?: boolean;
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input({ className, invalid, type = 'text', ...props }, ref) {
  return <input ref={ref} type={type} aria-invalid={invalid || undefined} className={cn('input', invalid && INVALID, className)} {...props} />;
});

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea({ className, invalid, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn('input min-h-[100px] resize-y', invalid && INVALID, className)}
      {...props}
    />
  );
});

export { Input, Textarea };