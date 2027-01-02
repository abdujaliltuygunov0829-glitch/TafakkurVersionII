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
      'bg-white text-[#1d0857] hover:bg-[#f4f1fc] shadow-[0_0_26px_rgba(168,85,247,0.32)] disabled:bg-white/30 disabled:text-[#1d0857]/60',
    secondary:
      'bg-[#261062]/70 text-[#f4f1fc] border border-[#c4b5fd]/22 hover:bg-[#2f1675]/80 hover:border-[#c4b5fd]/38 disabled:opacity-40',
    ghost:
      'bg-transparent text-[#cdc5e8] hover:text-white hover:bg-white/[0.08] disabled:opacity-40',
    danger:
      'bg-[#ef233c]/20 text-rose-100 border border-[#fb7185]/40 hover:bg-[#ef233c]/32 disabled:opacity-40',
  };

  const sizeClasses: Record<NonNullable<ButtonProps['size']>, string> = {
    sm: 'px-3 py-1.5 text-xs rounded-[6px]',
    md: 'px-4 py-2.5 text-sm rounded-[8px]',
    lg: 'px-6 py-3 text-base rounded-[8px]',
  };

  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 font-semibold transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7] focus-visible:ring-offset-2 focus-visible:ring-offset-[#1d0857] disabled:cursor-not-allowed',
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
  tone?:
    | 'default'
    | 'for'
    | 'against'
    | 'steelman'
    | 'gold'
    | 'emerald'
    | 'violet'
    | 'amber'
    | 'rose';
}

export const Badge: React.FC<BadgeProps> = ({
  tone = 'default',
  className,
  ...props
}) => {
  const tones: Record<NonNullable<BadgeProps['tone']>, string> = {
    default: 'bg-white/[0.08] text-[#cdc5e8] border-[#c4b5fd]/18',
    for: 'bg-[#2f7bff]/20 text-[#93c5fd] border-[#60a5fa]/40',
    against: 'bg-[#ef233c]/20 text-[#fda4af] border-[#fb7185]/40',
    steelman: 'bg-[#9333ea]/25 text-[#f0abfc] border-[#e879f9]/45',
    gold: 'bg-[#9333ea]/22 text-[#e879f9] border-[#a855f7]/40',
    emerald: 'bg-emerald-400/16 text-emerald-200 border-emerald-300/35',
    violet: 'bg-[#9333ea]/22 text-[#e9d5ff] border-[#a855f7]/40',
    amber: 'bg-amber-400/18 text-amber-200 border-amber-300/35',
    rose: 'bg-[#ef233c]/20 text-[#fda4af] border-[#fb7185]/40',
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f0430]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
    >
      <div className="glass-modal w-full max-w-md rounded-2xl p-6 shadow-2xl">
        <h2
          id="modal-title"
          className="font-display text-2xl font-semibold text-white"
        >
          {title}
        </h2>
        {description && (
          <p className="mt-2 text-sm leading-relaxed text-[#cdc5e8]">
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
      className="inline-flex rounded-xl border border-[#c4b5fd]/18 bg-[#261062]/50 p-1"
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
              'rounded-[7px] px-3.5 py-1.5 text-sm font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/80',
              active
                ? 'bg-white text-[#1d0857] shadow-sm'
                : 'text-[#cdc5e8] hover:text-white',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
