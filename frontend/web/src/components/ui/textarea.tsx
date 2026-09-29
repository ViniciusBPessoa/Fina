'use client';

import { forwardRef, useId } from 'react';
import { cn } from '@/lib/utils';
import { Field, controlClass, describedBy, type FieldProps } from './field';

interface TextareaProps
  extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'className'>, FieldProps {
  className?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, error, hint, className, id, ...props },
  ref,
) {
  const generatedId = useId();
  const textareaId = id ?? generatedId;

  return (
    <Field id={textareaId} label={label} error={error} hint={hint} className={className}>
      <textarea
        ref={ref}
        id={textareaId}
        rows={3}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(textareaId, error, hint)}
        className={cn(controlClass, 'resize-y py-2 leading-5', error && 'border-expense')}
        {...props}
      />
    </Field>
  );
});
