import React from 'react';
import { cn } from '@/lib/utils';

export function Card({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'rounded-xl border border-slate-800/80 bg-navy-900/90 shadow-lg shadow-black/25 backdrop-blur-sm',
        className
      )}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  subtitle,
  action,
  className,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/70 px-5 py-3.5',
        className
      )}
    >
      <div>
        <h3 className="text-sm font-semibold tracking-tight text-slate-100">{title}</h3>
        {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
      </div>
      {action && <div className="flex items-center gap-2">{action}</div>}
    </div>
  );
}

export function CardContent({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return <div className={cn('p-5', className)}>{children}</div>;
}

type BadgeVariant = 'default' | 'success' | 'warning' | 'danger' | 'info' | 'muted';

const BADGE_STYLES: Record<BadgeVariant, string> = {
  default: 'bg-slate-800 text-slate-200 border-slate-700',
  success: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  warning: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  danger: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
  info: 'bg-electric-500/15 text-electric-400 border-electric-500/30',
  muted: 'bg-slate-800/60 text-slate-400 border-slate-700/60',
};

export function Badge({
  variant = 'default',
  className,
  children,
}: {
  variant?: BadgeVariant;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium',
        BADGE_STYLES[variant],
        className
      )}
    >
      {children}
    </span>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'success' | 'ghost' | 'warning';

const BUTTON_STYLES: Record<ButtonVariant, string> = {
  primary: 'bg-electric-600 hover:bg-electric-500 text-white border-transparent shadow-sm shadow-electric-600/20',
  secondary: 'bg-navy-800 hover:bg-navy-700 text-slate-200 border-slate-700',
  danger: 'bg-rose-600/90 hover:bg-rose-500 text-white border-transparent',
  success: 'bg-emerald-600/90 hover:bg-emerald-500 text-white border-transparent',
  warning: 'bg-amber-600/90 hover:bg-amber-500 text-white border-transparent',
  ghost: 'bg-transparent hover:bg-navy-800 text-slate-300 border-transparent',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
}) {
  return (
    <button
      {...props}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-lg border font-medium transition-colors disabled:opacity-45 disabled:cursor-not-allowed',
        size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs sm:text-sm',
        BUTTON_STYLES[variant],
        className
      )}
    >
      {children}
    </button>
  );
}

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cn(
        'w-full rounded-lg border border-slate-700/80 bg-navy-950 px-3 py-2 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:border-electric-500 focus:outline-none focus:ring-1 focus:ring-electric-500',
        className
      )}
    />
  );
}

export function Select({
  className,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={cn(
        'rounded-lg border border-slate-700/80 bg-navy-950 px-3 py-2 text-xs sm:text-sm text-slate-100 focus:border-electric-500 focus:outline-none focus:ring-1 focus:ring-electric-500',
        className
      )}
    >
      {children}
    </select>
  );
}

export function statusBadgeVariant(status: string): BadgeVariant {
  switch (status) {
    case 'Completed':
    case 'active':
    case 'Normal':
      return 'success';
    case 'Queued':
    case 'Pending':
    case 'Processing':
      return 'info';
    case 'Deferred':
    case 'Warning':
    case 'Medium':
      return 'warning';
    case 'Failed':
    case 'Critical':
    case 'Near Exhaustion':
    case 'High':
      return 'danger';
    default:
      return 'muted';
  }
}
