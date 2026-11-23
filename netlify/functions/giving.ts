import { requireUser } from '../lib/auth';
import { clientTimeZone } from '../lib/time';

/**
 * The Giving page: donations as Stripe sees them, read from the
 * ORGANIZATION'S OWN Stripe account (where the website's giving form takes
 * gifts), never the agency account that STRIPE_CONFIG bills them from.
 *
 * Env: DONATIONS_STRIPE_KEY: a restricted key on the organization's account,
 *      read-only: Charges, Subscriptions, Balance (transaction fees).
 *
 * The account takes donations only (that is what its nonprofit rate rests
 * on), so every charge on it is a gift. Totals count money received: paid
 * charges less refunds. Bank (ACH) gifts still clearing are shown apart.
 *
 * Unconfigured, it answers { configured: false } and the page says what to set.
 */

/** Pinned: charge.invoice (how a monthly gift is told apart) was dropped in later API versions. */
const STRIPE_VERSION = '2024-06-20';
const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=120' };
const RECENT = 50;
const MAX_PAGES = 20;

interface Charge {
  id: string;
  created: number;
  amount: number;
  amount_refunded: number;
  refunded: boolean;
  status: 'succeeded' | 'pending' | 'failed';
  invoice: string | null;
  payment_intent: string | null;
  receipt_email: string | null;
  billing_details?: { name?: string | null; email?: string | null };
  payment_method_details?: { type?: string };
  balance_transaction?: { fee?: number } | string | null;
}

async function stripeGet<T>(path: string, params: Record<string, string | string[]>): Promise<T> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) for (const one of [v].flat()) qs.append(k, one);
  const res = await fetch(`https://api.stripe.com/v1/${path}?${qs}`, {
    headers: { Authorization: `Bearer ${process.env.DONATIONS_STRIPE_KEY}`, 'Stripe-Version': STRIPE_VERSION },
    signal: AbortSignal.timeout(10_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`Stripe ${path} ${res.status}: ${data?.error?.message ?? 'no detail'}`);
  return data as T;
}

/** Unix seconds at local midnight on a calendar date in the client's time zone. */
function zonedMidnight(year: number, month: number, day: number): number {
  const guess = Date.UTC(year, month - 1, day);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: clientTimeZone(), hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
  }).formatToParts(guess);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asLocal = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return Math.floor((guess - (asLocal - guess)) / 1000);
}

function today() {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: clientTimeZone() }).format(new Date()).split('-').map(Number);
  return { y: y!, m: m! };
}

const kept = (c: Charge) => (c.status === 'succeeded' ? c.amount - c.amount_refunded : 0);
const fee = (c: Charge) => (c.balance_transaction && typeof c.balance_transaction === 'object' ? c.balance_transaction.fee ?? 0 : 0);

function tally(charges: Charge[], from: number) {
  const inRange = charges.filter((c) => c.created >= from && kept(c) > 0);
  const gross = inRange.reduce((s, c) => s + kept(c), 0);
  return { gross, net: gross - inRange.reduce((s, c) => s + fee(c), 0), count: inRange.length };
}

function status(c: Charge) {
  if (c.status === 'pending') return 'clearing';
  if (c.status === 'failed') return 'failed';
  if (c.refunded) return 'refunded';
  if (c.amount_refunded > 0) return 'partly-refunded';
  return 'received';
}

export async function handler(event: { headers: Record<string, string> }) {
  const auth = await requireUser(event);
  if ('statusCode' in auth) return auth;

  if (!process.env.DONATIONS_STRIPE_KEY) {
    return { statusCode: 200, headers: JSON_HEADERS, body: JSON.stringify({ configured: false }) };
  }

  const { y, m } = today();
  const monthStart = zonedMidnight(y, m, 1);
  const yearStart = zonedMidnight(y, 1, 1);
  // Early January still shows the last few months of gifts in the list
  const since = Math.min(yearStart, Math.floor(Date.now() / 1000) - 90 * 86_400);

  try {
    const charges: Charge[] = [];
    let after: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const batch = await stripeGet<{ data: Charge[]; has_more: boolean }>('charges', {
        limit: '100',
        'created[gte]': String(since),
        'expand[]': 'data.balance_transaction',
        ...(after ? { starting_after: after } : {}),
      });
      charges.push(...batch.data);
      if (!batch.has_more || !batch.data.length) break;
      after = batch.data[batch.data.length - 1]!.id;
    }

    const subs = await stripeGet<{ data: { items: { data: { price: { unit_amount: number | null; recurring: { interval: string; interval_count: number } | null }; quantity?: number }[] } }[] }>(
      'subscriptions',
      { status: 'active', limit: '100' },
    );
    const perMonth = subs.data.reduce(
      (sum, s) =>
        sum +
        s.items.data.reduce((t, item) => {
          const r = item.price.recurring;
          const each = (item.price.unit_amount ?? 0) * (item.quantity ?? 1);
          // Monthly is the norm here; yearly or weekly gifts are scaled to a month
          const factor = !r ? 0 : r.interval === 'month' ? 1 / r.interval_count : r.interval === 'year' ? 1 / (12 * r.interval_count) : r.interval === 'week' ? 52 / (12 * r.interval_count) : 0;
          return t + Math.round(each * factor);
        }, 0),
      0,
    );

    const clearing = charges.filter((c) => c.status === 'pending');
    const body = {
      configured: true,
      timeZone: clientTimeZone(),
      month: tally(charges, monthStart),
      year: tally(charges, yearStart),
      monthlyPartners: { count: subs.data.length, perMonth },
      clearing: { count: clearing.length, amount: clearing.reduce((s, c) => s + c.amount, 0) },
      gifts: charges.slice(0, RECENT).map((c) => ({
        id: c.payment_intent ?? c.id,
        created: c.created,
        name: c.billing_details?.name ?? '',
        email: c.billing_details?.email ?? c.receipt_email ?? '',
        amount: c.amount,
        refunded: c.amount_refunded,
        monthly: Boolean(c.invoice),
        bank: c.payment_method_details?.type === 'us_bank_account',
        status: status(c),
      })),
    };
    return { statusCode: 200, headers: JSON_HEADERS, body: JSON.stringify(body) };
  } catch (err) {
    console.error('giving failed:', err instanceof Error ? err.message : err);
    return { statusCode: 502, body: JSON.stringify({ error: 'Giving could not be loaded from Stripe.' }) };
  }
}
