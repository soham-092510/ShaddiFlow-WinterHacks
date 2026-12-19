import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const DEMO_WEDDING_ID = 'wed_sharma_kapoor_2026';
export const DEMO_LUNCH_EVENT_ID = 'evt_royal_lunch';

export function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function labelizeDietary(d: string): string {
  const map: Record<string, string> = {
    vegetarian: 'Vegetarian',
    jain: 'Jain',
    vegan: 'Vegan',
    non_veg: 'Non-veg',
    eggetarian: 'Eggetarian',
    kids: 'Kids meal',
  };
  return map[d] ?? d;
}

export function labelizeSide(s: string): string {
  const map: Record<string, string> = {
    bride: "Bride's family",
    groom: "Groom's family",
    both: 'Mutual family',
    friend: 'Friends',
    colleague: 'Colleagues',
  };
  return map[s] ?? s;
}
