'use client';

import { forwardRef, useId } from 'react';
import { cn } from '@/lib/utils';

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, error, className, id, children, ...props },
  ref,
) {
  const generatedId = useId();
  const selectId = id ?? generatedId;

  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={selectId} className="text-sm font-medium">
          {label}
        </label>
      )}
      <select
        ref={ref}
        id={selectId}
        aria-invalid={error ? true : undefined}
        className={cn(
          'border-input bg-card h-10 w-full rounded-md border px-3 text-sm',
          'focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none',
          error && 'border-expense',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      {error && (
        <p className="text-expense text-xs" role="alert">
          {error}
        </p>
      )}
    </div>
  );
});
