/** What netlify/functions/giving.ts returns: the organization's own Stripe, read-only. */
export type GiftStatus = 'received' | 'clearing' | 'failed' | 'refunded' | 'partly-refunded';

export interface Gift {
  id: string;
  created: number;
  name: string;
  email: string;
  amount: number;
  refunded: number;
  monthly: boolean;
  bank: boolean;
  status: GiftStatus;
}

export interface GivingTotals { gross: number; net: number; count: number }

export interface Giving {
  configured: boolean;
  timeZone?: string;
  month?: GivingTotals;
  year?: GivingTotals;
  monthlyPartners?: { count: number; perMonth: number };
  clearing?: { count: number; amount: number };
  gifts?: Gift[];
}

/** Whole dollars stay whole ($50), cents show when there are any ($120.47). */
export const money = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
