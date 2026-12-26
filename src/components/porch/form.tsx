import type { ReactNode } from 'react';

export const Labeled = ({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) => (
  <label className='block space-y-1.5'>
    <span className='block text-[15px] font-semibold'>{label}</span>
    {children}
    {hint ? <span className='block text-[15px] text-muted-foreground'>{hint}</span> : null}
  </label>
);

export const Choice = ({ value, onChange, options, label }: {
  value: string; onChange(value: string): void; options: [string, string][]; label?: string;
}) => (
  <select
    aria-label={label}
    value={value}
    onChange={(e) => onChange(e.target.value)}
    className='h-10 w-full min-w-0 rounded border border-input bg-card px-2.5 text-base'
  >
    {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
  </select>
);

/**
 * The text in a form's fields, read when it is sent. The account forms keep no
 * state of their own, so what is typed or filled in before the page is ready
 * is never lost.
 */
export const fields = <K extends string>(form: HTMLFormElement, ...names: K[]) => {
  const data = new FormData(form);
  return Object.fromEntries(names.map((n) => [n, String(data.get(n) ?? '')])) as Record<K, string>;
};
