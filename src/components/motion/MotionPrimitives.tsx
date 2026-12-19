import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useInView, animate } from 'framer-motion';
import { cn } from '@/lib/utils';

/**
 * Shared ShaadiFlow motion tokens — weighted architectural deceleration,
 * never bouncy or frantic. Complies with global UI & Motion HQ standard.
 */
export const SF_EASE = [0.22, 1, 0.36, 1] as const;

export const SF_SPRING = {
  type: 'spring' as const,
  stiffness: 380,
  damping: 32,
  mass: 0.9,
};

export const SF_TRANSITION = {
  fast: { duration: 0.18, ease: SF_EASE },
  base: { duration: 0.32, ease: SF_EASE },
  editorial: { duration: 0.56, ease: SF_EASE },
};

/**
 * Smooth page/view arrival transition using GPU transform + opacity only.
 */
export function PageTransition({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={SF_TRANSITION.base}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Scroll-triggered section reveal (plays once, never replays on scroll up).
 */
export function RevealSection({
  children,
  className,
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.12 });
  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: 18 }}
      animate={inView ? { opacity: 1, y: 0 } : { opacity: 0, y: 18 }}
      transition={{ duration: 0.55, delay, ease: SF_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Staggered grid/list choreography for cards, KPIs, and pipeline states.
 */
export function StaggerGroup({
  children,
  className,
  stagger = 0.045,
}: {
  children: React.ReactNode;
  className?: string;
  stagger?: number;
}) {
  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: { staggerChildren: stagger },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 12 },
        visible: { opacity: 1, y: 0, transition: { duration: 0.42, ease: SF_EASE } },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Tabular numeric counter that animates smoothly when data loads or updates.
 * Automatically snaps immediately when prefers-reduced-motion is active.
 */
export function AnimatedNumber({
  value,
  decimals = 0,
  suffix = '',
  className,
}: {
  value: number;
  decimals?: number;
  suffix?: string;
  className?: string;
}) {
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(0);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setDisplay(value);
      prevRef.current = value;
      return;
    }
    const controls = animate(prevRef.current, value, {
      duration: 0.65,
      ease: SF_EASE,
      onUpdate: (latest) => setDisplay(latest),
    });
    prevRef.current = value;
    return () => controls.stop();
  }, [value]);

  const formatted =
    decimals > 0 ? display.toFixed(decimals) : Math.round(display).toLocaleString('en-IN');

  return (
    <span className={cn('tabular-nums', className)}>
      {formatted}
      {suffix}
    </span>
  );
}

/**
 * Accessible animated modal overlay with backdrop fade and gentle scale lift.
 */
export function MotionModal({
  open,
  onClose,
  children,
  className,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={SF_TRANSITION.fast}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/40 backdrop-blur-[2px] p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={SF_TRANSITION.base}
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'w-full max-w-md bg-white border border-[#E5DDD0] rounded-2xl shadow-[0_18px_48px_rgba(28,25,23,0.14)]',
              className
            )}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Subtle warm status pulse dot (calm, non-distracting).
 */
export function StatusPulse({
  tone = 'emerald',
  className,
}: {
  tone?: 'emerald' | 'gold' | 'rose';
  className?: string;
}) {
  const bg = {
    emerald: 'bg-[#0E4D3A]',
    gold: 'bg-[#B0893E]',
    rose: 'bg-[#B8646C]',
  }[tone];
  return (
    <span className={cn('relative inline-flex h-2 w-2 shrink-0', className)} aria-hidden="true">
      <span className={cn('animate-ping absolute inline-flex h-full w-full rounded-full opacity-55', bg)} />
      <span className={cn('relative inline-flex rounded-full h-2 w-2', bg)} />
    </span>
  );
}
