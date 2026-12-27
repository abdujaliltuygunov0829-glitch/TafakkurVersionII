import React, { useEffect } from 'react';

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

// -----------------------------------------------------------------------------
// Button
// -----------------------------------------------------------------------------

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  className,
  ...props
}) => {
  const variantClasses: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary:
      'bg-[#f3efe6] text-[#07090e] hover:bg-white shadow-[0_0_24px_rgba(243,239,230,0.16)] disabled:bg-[#f3efe6]/30 disabled:text-[#07090e]/60',
    secondary:
      'bg-white/[0.06] text-[#f3efe6] border border-white/12 hover:bg-white/[0.11] hover:border-white/20 disabled:opacity-40',
    ghost:
      'bg-transparent text-[#c6c0b4] hover:text-[#f3efe6] hover:bg-white/[0.06] disabled:opacity-40',
    danger:
      'bg-red-500/15 text-red-200 border border-red-400/30 hover:bg-red-500/25 disabled:opacity-40',
  };

  const sizeClasses: Record<NonNullable<ButtonProps['size']>, string> = {
    sm: 'px-3 py-1.5 text-xs rounded-lg',
    md: 'px-4 py-2.5 text-sm rounded-xl',
    lg: 'px-6 py-3 text-base rounded-xl',
  };

  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 font-medium transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#07090e] disabled:cursor-not-allowed',
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    />
  );
};

// -----------------------------------------------------------------------------
// Card
// -----------------------------------------------------------------------------

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  subtle?: boolean;
}

export const Card: React.FC<CardProps> = ({
  subtle = false,
  className,
  ...props
}) => (
  <div
    className={cn(
      subtle ? 'glass-subtle' : 'glass-panel',
      'rounded-2xl p-5 sm:p-6',
      className,
    )}
    {...props}
  />
);

// -----------------------------------------------------------------------------
// Badge
// -----------------------------------------------------------------------------

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: 'default' | 'gold' | 'emerald' | 'violet' | 'amber' | 'rose';
}

export const Badge: React.FC<BadgeProps> = ({
  tone = 'default',
  className,
  ...props
}) => {
  const tones: Record<NonNullable<BadgeProps['tone']>, string> = {
    default: 'bg-white/[0.06] text-[#c6c0b4] border-white/10',
    gold: 'bg-amber-400/12 text-amber-200 border-amber-300/25',
    emerald: 'bg-emerald-400/12 text-emerald-200 border-emerald-300/25',
    violet: 'bg-violet-400/15 text-violet-200 border-violet-300/30',
    amber: 'bg-amber-500/15 text-amber-200 border-amber-400/30',
    rose: 'bg-rose-500/15 text-rose-200 border-rose-400/30',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium tracking-wide',
        tones[tone],
        className,
      )}
      {...props}
    />
  );
};

// -----------------------------------------------------------------------------
// Modal / Dialog
// -----------------------------------------------------------------------------

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  description,
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
    >
      <div className="glass-panel w-full max-w-md rounded-2xl p-6 shadow-2xl">
        <h2
          id="modal-title"
          className="font-display text-2xl font-semibold text-[#f3efe6]"
        >
          {title}
        </h2>
        {description && (
          <p className="mt-2 text-sm leading-relaxed text-[#c6c0b4]">
            {description}
          </p>
        )}
        <div className="mt-5">{children}</div>
      </div>
    </div>
  );
};

// -----------------------------------------------------------------------------
// Tabs
// -----------------------------------------------------------------------------

export interface TabOption<T extends string> {
  readonly id: T;
  readonly label: string;
}

export function Tabs<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly TabOption<T>[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div
      role="tablist"
      className="inline-flex rounded-xl border border-white/10 bg-white/[0.03] p-1"
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(opt.id)}
            className={cn(
              'rounded-lg px-3.5 py-1.5 text-sm font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70',
              active
                ? 'bg-[#f3efe6] text-[#07090e] shadow-sm'
                : 'text-[#c6c0b4] hover:text-[#f3efe6]',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
