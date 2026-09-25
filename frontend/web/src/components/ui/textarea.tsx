'use client';

import { forwardRef, useId } from 'react';
import { cn } from '@/lib/utils';

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, error, className, id, ...props },
  ref,
) {
  const generatedId = useId();
  const textareaId = id ?? generatedId;

  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={textareaId} className="text-sm font-medium">
          {label}
        </label>
      )}
      <textarea
        ref={ref}
        id={textareaId}
        rows={3}
        aria-invalid={error ? true : undefined}
        className={cn(
          'border-input bg-card w-full rounded-md border px-3 py-2 text-sm',
          'focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none',
          error && 'border-expense',
          className,
        )}
        {...props}
      />
      {error && (
        <p className="text-expense text-xs" role="alert">
          {error}
        </p>
      )}
    </div>
  );
});
