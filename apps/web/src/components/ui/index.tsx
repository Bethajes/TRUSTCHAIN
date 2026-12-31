'use client';
import * as RadixDialog from '@radix-ui/react-dialog';
import { ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react';
import Link from 'next/link';
import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn, label as toLabel } from '@/lib/format';

const variants = {
  primary: 'bg-brand-strong text-white hover:bg-brand',
  secondary: 'border border-line bg-raised text-ink hover:border-muted',
  ghost: 'text-muted hover:bg-raised hover:text-ink',
  danger: 'border border-bad/50 text-bad hover:bg-bad/10',
};
type Variant = keyof typeof variants;
const buttonClass = (variant: Variant, small?: boolean) =>
  cn(
    'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
    small ? 'min-h-9 px-3 text-sm' : 'min-h-11 px-4 text-[15px]',
    variants[variant],
  );

export function Button({
  variant = 'primary',
  small,
  busy,
  className,
  children,
  disabled,
  type = 'button',
  ...props
}: ComponentProps<'button'> & { variant?: Variant; small?: boolean; busy?: boolean }) {
  return (
    <button type={type} className={cn(buttonClass(variant, small), className)} disabled={disabled || busy} aria-busy={busy} {...props}>
      {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function LinkButton({
  variant = 'primary',
  small,
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant; small?: boolean }) {
  return <Link className={cn(buttonClass(variant, small), className)} {...props} />;
}

export function Card({
  title,
  action,
  className,
  children,
}: {
  title?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn('min-w-0 rounded-xl border border-line bg-panel p-5', className)}>
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          {title && <h2 className="text-lg font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

const tones = {
  neutral: 'bg-raised text-muted',
  info: 'bg-brand/15 text-[#93bbfd]',
  good: 'bg-good/15 text-good',
  warn: 'bg-warn/15 text-warn',
  bad: 'bg-bad/15 text-bad',
  gold: 'bg-gold/15 text-gold',
};
export type Tone = keyof typeof tones;
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-[13px] font-medium', tones[tone])}>
      {children}
    </span>
  );
}

const STATUS_TONES: Record<string, Tone> = {
  REQUESTED: 'info',
  NEGOTIATING: 'info',
  AWAITING_SIGNATURES: 'warn',
  SIGNED: 'warn',
  AWAITING_FUNDING: 'warn',
  ACTIVE: 'info',
  DISPUTED: 'bad',
  COMPLETED: 'good',
  REFUNDED: 'neutral',
  SETTLED: 'neutral',
  CANCELLED: 'neutral',
  DECLINED: 'neutral',
  PENDING: 'warn',
  PASSED: 'good',
  FAILED: 'bad',
  VERIFIED: 'gold',
  REJECTED: 'bad',
  CONFIRMED: 'good',
  DROPPED: 'bad',
  OPEN: 'warn',
  DECIDED: 'info',
  EXECUTED: 'good',
  RECALLED: 'bad',
  DELIVERED: 'good',
  IN_TRANSIT: 'info',
  AT_CUSTOMS: 'warn',
};
export const StatusBadge = ({ status }: { status: string }) => <Badge tone={STATUS_TONES[status] ?? 'neutral'}>{toLabel(status)}</Badge>;

const control =
  'w-full min-h-11 rounded-lg border border-line bg-ground px-3 text-base text-ink placeholder:text-muted/60 focus:border-brand focus:outline-none';
export const Input = ({ className, ...props }: ComponentProps<'input'>) => <input className={cn(control, className)} {...props} />;
export const Textarea = ({ className, ...props }: ComponentProps<'textarea'>) => (
  <textarea rows={3} className={cn(control, 'py-2', className)} {...props} />
);
export const Select = ({ className, ...props }: ComponentProps<'select'>) => <select className={cn(control, className)} {...props} />;

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      {children(id)}
      {hint && !error && <p className="mt-1 text-[13px] text-muted">{hint}</p>}
      {error && (
        <p role="alert" className="mt-1 text-[13px] text-bad">
          {error}
        </p>
      )}
    </div>
  );
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <RadixDialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-line bg-panel p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <RadixDialog.Title className="text-lg font-semibold">{title}</RadixDialog.Title>
            <RadixDialog.Close className="rounded-md p-1 text-muted hover:text-ink" aria-label="Close">
              <X className="size-5" />
            </RadixDialog.Close>
          </div>
          <RadixDialog.Description className={description ? 'mb-4 text-[15px] text-muted' : 'sr-only'}>
            {description ?? title}
          </RadixDialog.Description>
          {children}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

export function PageHeader({ title, description, action }: { title: ReactNode; description?: ReactNode; action?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-muted">{description}</p>}
      </div>
      {action}
    </header>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line px-6 py-12 text-center">
      <p className="font-medium">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-md text-[15px] text-muted">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export const Skeleton = ({ className }: { className?: string }) => <div className={cn('animate-pulse rounded-lg bg-raised', className)} />;

/** Loading, error and content states of a query, handled in one place. */
export function QueryState<T>({
  query,
  children,
  loading,
}: {
  query: { data: T | undefined; error: Error | null; refetch: () => unknown };
  children: (data: T) => ReactNode;
  loading?: ReactNode;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.error)
    return (
      <EmptyState
        title="This could not be loaded"
        action={
          <Button variant="secondary" onClick={() => query.refetch()}>
            Try again
          </Button>
        }
      >
        {query.error.message}
      </EmptyState>
    );
  return (
    <div role="status" aria-label="Loading">
      {loading ?? <Skeleton className="h-40" />}
    </div>
  );
}

export function Stat({ label, value, hint, accent }: { label: string; value: ReactNode; hint?: ReactNode; accent?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-panel p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className={cn('mt-1 break-words text-xl font-semibold tabular-nums', accent && 'text-gold')}>{value}</p>
      {hint && <p className="mt-1 text-[13px] text-muted">{hint}</p>}
    </div>
  );
}

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-[15px]">
        <thead className="border-b border-line text-sm text-muted">
          <tr>
            {head.map((h) => (
              <th key={h} className="py-2 pr-4 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line/70 [&_td]:py-3 [&_td]:pr-4">{children}</tbody>
      </table>
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-3 text-sm text-muted">
      <span>
        Page {page} of {pages}, {total} in total
      </span>
      <span className="flex gap-2">
        <Button small variant="secondary" aria-label="Previous page" disabled={page <= 1} onClick={() => onChange(page - 1)}>
          <ChevronLeft className="size-4" />
        </Button>
        <Button small variant="secondary" aria-label="Next page" disabled={page >= pages} onClick={() => onChange(page + 1)}>
          <ChevronRight className="size-4" />
        </Button>
      </span>
    </nav>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  items,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label: string }[];
}) {
  return (
    <div role="tablist" className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {items.map((t) => (
        <button
          key={t.value}
          role="tab"
          type="button"
          aria-selected={t.value === value}
          onClick={() => onChange(t.value)}
          className={cn(
            '-mb-px min-h-11 whitespace-nowrap border-b-2 px-4 text-[15px]',
            t.value === value ? 'border-brand font-medium text-ink' : 'border-transparent text-muted hover:text-ink',
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function DefinitionList({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-sm text-muted">{k}</dt>
          <dd className="break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Horizontal bars for a small set of categories. */
export function Bars({ data }: { data: { label: string; value: number; text: string }[] }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <ul className="space-y-3">
      {data.map((d) => (
        <li key={d.label}>
          <div className="mb-1 flex justify-between gap-3 text-sm">
            <span>{d.label}</span>
            <span className="tabular-nums text-muted">{d.text}</span>
          </div>
          <div className="h-2 rounded-full bg-raised">
            <div className="h-2 rounded-full bg-brand" style={{ width: `${Math.max(2, (d.value / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
