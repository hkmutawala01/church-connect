import type { ReactNode } from 'react';

export function FormField({
  label,
  htmlFor,
  error,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-[var(--cc-text)]">
        {label}
      </label>
      {children}
      {hint && !error ? <p className="text-xs text-[var(--cc-text-subtle)]">{hint}</p> : null}
      {error ? <p className="text-xs text-[var(--cc-danger)]">{error}</p> : null}
    </div>
  );
}

export const inputClasses =
  'w-full rounded-[var(--cc-radius)] border border-[var(--cc-border)] bg-white px-3 py-2 text-sm text-[var(--cc-text)] placeholder:text-[var(--cc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand transition';

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputClasses} ${props.className ?? ''}`} />;
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`${inputClasses} min-h-24 ${props.className ?? ''}`} />;
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${inputClasses} ${props.className ?? ''}`} />;
}
