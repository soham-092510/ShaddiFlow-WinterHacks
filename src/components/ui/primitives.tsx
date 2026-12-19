import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '@/lib/utils';
import { SF_EASE } from '@/components/motion/MotionPrimitives';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'gold';
  size?: 'sm' | 'md' | 'lg';
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', ...props }, ref) => {
    const variants = {
      primary: 'bg-[#0E4D3A] text-[#FAF7F2] hover:bg-[#093A2B] border border-[#0E4D3A] shadow-xs',
      secondary: 'bg-[#F2ECE1] text-[#1C1917] hover:bg-[#E8DFD0] border border-[#E5DDD0]',
      outline: 'bg-white text-[#1C1917] hover:bg-[#FAF7F2] border border-[#DDD3C3]',
      ghost: 'bg-transparent text-[#4F4942] hover:bg-[#F2ECE1] hover:text-[#1C1917] border border-transparent',
      danger: 'bg-[#B8646C] text-white hover:bg-[#A04E56] border border-[#B8646C]',
      gold: 'bg-[#B0893E] text-white hover:bg-[#967332] border border-[#B0893E]',
    };
    const sizes = {
      sm: 'px-3 py-1.5 text-sm font-semibold rounded-lg gap-1.5',
      md: 'px-4 py-2 text-sm font-semibold rounded-lg gap-2',
      lg: 'px-5 py-2.5 text-base font-semibold rounded-xl gap-2',
    };
    return (
      <button
        ref={ref}
        className={cn(
          'inline-flex items-center justify-center whitespace-nowrap cursor-pointer transition-[background-color,border-color,transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0E4D3A] disabled:opacity-50 disabled:pointer-events-none',
          variants[variant],
          sizes[size],
          className
        )}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';

export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'bg-white border border-[#E5DDD0] rounded-2xl shadow-[0_1px_2px_rgba(28,25,23,0.04)]',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: React.ReactNode;
  tone?: 'emerald' | 'gold' | 'rose' | 'neutral' | 'teal';
  className?: string;
}) {
  const tones = {
    emerald: 'bg-[#E8F1ED] text-[#0E4D3A] border-[#C5DDD3]',
    gold: 'bg-[#F6EFE0] text-[#8A6724] border-[#E8D5AF]',
    rose: 'bg-[#F8ECEE] text-[#9E4750] border-[#E8C9CC]',
    teal: 'bg-[#E7F2F3] text-[#1A5D66] border-[#C2DFE2]',
    neutral: 'bg-[#F2ECE1] text-[#4F4942] border-[#E5DDD0]',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        tones[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-xl bg-[#EAE2D4]', className)} />;
}

export function ShaadiLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg width="30" height="30" viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <rect width="32" height="32" rx="9" fill="#0E4D3A" />
        <path
          d="M16 6.5C18.6 10.2 21.1 12.1 24.5 13.4C21.1 14.7 18.6 16.6 16 20.5C13.4 16.6 10.9 14.7 7.5 13.4C10.9 12.1 13.4 10.2 16 6.5Z"
          fill="#D4AF6A"
        />
        <circle cx="16" cy="24" r="2" fill="#FAF7F2" />
      </svg>
      {!compact && (
        <span className="text-lg font-semibold tracking-tight text-[#1C1917]">
          Shaadi<span className="text-[#0E4D3A]">Flow</span>
        </span>
      )}
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D8CFC0] bg-[#FCF9F4] px-6 py-12 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#E8F1ED] text-[#0E4D3A]">
        {icon}
      </div>
      <h3 className="text-base font-semibold text-[#1C1917]">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-[#7A7269]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Toast({
  message,
  tone = 'emerald',
  onClose,
}: {
  message: string;
  tone?: 'emerald' | 'rose' | 'gold';
  onClose: () => void;
}) {
  const styles = {
    emerald: 'bg-[#0E4D3A] text-[#FAF7F2] border-[#0A3A2B]',
    rose: 'bg-[#9E4750] text-white border-[#863840]',
    gold: 'bg-[#8A6724] text-white border-[#73551D]',
  };
  return (
    <AnimatePresence>
      <motion.div
        role="status"
        initial={{ opacity: 0, y: 16, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.96 }}
        transition={{ duration: 0.24, ease: SF_EASE }}
        className={cn(
          'fixed bottom-5 right-5 z-[90] flex items-center gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-[0_12px_32px_rgba(28,25,23,0.18)]',
          styles[tone]
        )}
      >
        <span>{message}</span>
        <button onClick={onClose} className="ml-1 opacity-80 hover:opacity-100 cursor-pointer" aria-label="Dismiss notification">
          ×
        </button>
      </motion.div>
    </AnimatePresence>
  );
}
