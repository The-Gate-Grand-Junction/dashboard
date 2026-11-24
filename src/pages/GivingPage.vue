<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { HandHeart, CalendarDays, Repeat, Landmark, RefreshCw, ExternalLink } from 'lucide-vue-next';
import DashboardLayout from '@/components/layout/DashboardLayout.vue';
import { useAuthToken } from '@/composables/useAuthToken';
import { apiFetch } from '@/composables/useApi';

// Gifts from the website's giving form, read from the organization's own
// Stripe account (netlify/functions/giving.ts).
type Status = 'received' | 'clearing' | 'failed' | 'refunded' | 'partly-refunded';
interface Gift {
  id: string; created: number; name: string; email: string;
  amount: number; refunded: number; monthly: boolean; bank: boolean; status: Status;
}
interface Totals { gross: number; net: number; count: number }
interface Giving {
  configured: boolean;
  timeZone?: string;
  month?: Totals;
  year?: Totals;
  monthlyPartners?: { count: number; perMonth: number };
  clearing?: { count: number; amount: number };
  gifts?: Gift[];
}

const authToken = useAuthToken();
const loading = ref(true);
const error = ref<string | null>(null);
const data = ref<Giving | null>(null);

async function load() {
  loading.value = true;
  error.value = null;
  try {
    data.value = await apiFetch<Giving>('/.netlify/functions/giving', { token: await authToken() });
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Giving could not be loaded.';
  } finally {
    loading.value = false;
  }
}
onMounted(load);

const money = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
const day = (s: number) =>
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: data.value?.timeZone }).format(s * 1000);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const monthName = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date());

const STATUS: Record<Status, string> = {
  received: 'Received',
  clearing: 'Bank transfer clearing',
  failed: "Didn't go through",
  refunded: 'Refunded',
  'partly-refunded': 'Partly refunded',
};

const tiles = computed(() => {
  const d = data.value;
  if (!d?.month || !d.year || !d.monthlyPartners) return [];
  return [
    { icon: HandHeart, label: `Given in ${monthName}`, value: money(d.month.gross), sub: `${plural(d.month.count, 'gift', 'gifts')} · ${money(d.month.net)} after Stripe fees` },
    { icon: CalendarDays, label: 'Given this year', value: money(d.year.gross), sub: `${plural(d.year.count, 'gift', 'gifts')} · ${money(d.year.net)} after Stripe fees` },
    { icon: Repeat, label: 'Monthly partners', value: String(d.monthlyPartners.count), sub: d.monthlyPartners.count ? `${money(d.monthlyPartners.perMonth)} each month` : 'No monthly gifts yet' },
  ];
});
</script>

<template>
  <DashboardLayout page-title="Giving">
    <div class="giving">
      <div v-if="loading" class="giving__tiles">
        <div v-for="n in 3" :key="n" class="giving__skeleton"></div>
      </div>

      <div v-else-if="error" class="card giving__notice">
        <p>{{ error }}</p>
        <button type="button" class="giving__retry" @click="load"><RefreshCw :size="14" aria-hidden="true" /> Try again</button>
      </div>

      <div v-else-if="data && !data.configured" class="card giving__notice">
        <p class="giving__notice-title">Giving isn't connected yet</p>
        <p>This page still needs connecting to your Stripe account. Once it is, gifts from the website show up here.</p>
      </div>

      <template v-else-if="data">
        <div class="giving__tiles">
          <div v-for="t in tiles" :key="t.label" class="giving__tile">
            <p class="giving__tile-label"><component :is="t.icon" :size="16" aria-hidden="true" />{{ t.label }}</p>
            <p class="giving__tile-value">{{ t.value }}</p>
            <p class="giving__tile-sub">{{ t.sub }}</p>
          </div>
        </div>

        <p v-if="data.clearing?.count" class="giving__clearing">
          <Landmark :size="16" aria-hidden="true" />
          {{ plural(data.clearing.count, 'bank transfer', 'bank transfers') }} ({{ money(data.clearing.amount) }})
          {{ data.clearing.count === 1 ? 'is' : 'are' }} still clearing. Bank gifts usually arrive within 4 business days and count once they do.
        </p>

        <section class="card" aria-labelledby="gifts-title">
          <div class="card__head">
            <h2 id="gifts-title" class="card__title">Recent gifts</h2>
            <a href="https://dashboard.stripe.com/payments" target="_blank" rel="noopener" class="card__link">
              Open Stripe <ExternalLink :size="12" aria-hidden="true" class="giving__ext" /><span class="sr-only"> (opens in a new tab)</span>
            </a>
          </div>

          <p v-if="!data.gifts?.length" class="card__empty">No gifts yet. Gifts made on the website's Donate page will appear here.</p>

          <div v-else class="giving__table-wrap">
            <table class="giving__table">
              <thead>
                <tr><th scope="col">Date</th><th scope="col">Donor</th><th scope="col" class="giving__num">Amount</th><th scope="col">Type</th><th scope="col">Status</th></tr>
              </thead>
              <tbody>
                <tr v-for="g in data.gifts" :key="g.id">
                  <td class="giving__nowrap">{{ day(g.created) }}</td>
                  <td>
                    <span class="giving__donor">{{ g.name || 'Anonymous' }}</span>
                    <a v-if="g.email" :href="`mailto:${g.email}`" class="giving__email">{{ g.email }}</a>
                  </td>
                  <td class="giving__num giving__nowrap">{{ money(g.amount) }}</td>
                  <td class="giving__nowrap">{{ g.monthly ? 'Monthly' : 'One-time' }}{{ g.bank ? ' · Bank' : '' }}</td>
                  <td><span class="giving__status" :class="`giving__status--${g.status}`">{{ STATUS[g.status] }}</span></td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="giving__foot">Totals count gifts received, less any refunds. Every donor gets an emailed receipt for their tax records.</p>
        </section>
      </template>
    </div>
  </DashboardLayout>
</template>

<style scoped>
.giving { display: grid; gap: 1.25rem; }

.giving__tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)); gap: 0.75rem; }
.giving__tile {
  background-color: var(--color-surface); border: 1px solid var(--color-border);
  border-radius: var(--border-radius); padding: 1rem 1.125rem;
}
.giving__tile-label {
  display: flex; align-items: center; gap: 0.375rem; margin-bottom: 0.375rem;
  font-size: 0.75rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em;
  color: var(--color-text-secondary);
}
.giving__tile-value {
  font-family: var(--font-heading); font-weight: 400; letter-spacing: 0.02em; line-height: 1;
  font-size: 2.5rem; color: var(--color-text);
}
.giving__tile-sub { margin-top: 0.375rem; font-size: 0.8125rem; color: var(--color-text-secondary); }
.giving__skeleton { height: 7.5rem; border-radius: var(--border-radius); background-color: var(--color-border); opacity: 0.5; }

.giving__clearing {
  display: flex; align-items: flex-start; gap: 0.5rem; padding: 0.75rem 1rem;
  border-left: 3px solid var(--color-info); background-color: var(--color-surface);
  font-size: 0.875rem; color: var(--color-text);
}

.giving__notice { display: grid; gap: 0.5rem; justify-items: start; color: var(--color-text-secondary); }
.giving__notice-title { font-weight: 600; color: var(--color-text); }
.giving__retry {
  display: inline-flex; align-items: center; gap: 0.375rem; padding: 0.5rem 0.875rem;
  border: 1px solid var(--color-border); border-radius: var(--border-radius);
  background: none; color: var(--color-text); font-weight: 600; cursor: pointer;
}

.giving__ext { display: inline; vertical-align: -1px; }
.giving__table-wrap { overflow-x: auto; }
.giving__table { width: 100%; border-collapse: collapse; font-size: 0.875rem; }
.giving__table th {
  padding: 0 0.75rem 0.5rem; text-align: left; font-size: 0.75rem; font-weight: 600;
  text-transform: uppercase; letter-spacing: 0.06em; color: var(--color-text-secondary);
  border-bottom: 1px solid var(--color-border);
}
.giving__table td { padding: 0.75rem; border-bottom: 1px solid var(--color-border); vertical-align: top; color: var(--color-text); }
.giving__table tr:last-child td { border-bottom: none; }
.giving__num { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
.giving__nowrap { white-space: nowrap; }
.giving__donor { display: block; font-weight: 600; }
.giving__email { font-size: 0.8125rem; color: var(--color-text-secondary); text-decoration: underline; word-break: break-all; }

.giving__status {
  display: inline-block; padding: 0.125rem 0.5rem; border-radius: 999px; white-space: nowrap;
  font-size: 0.75rem; font-weight: 600; border: 1px solid currentColor;
}
.giving__status--received { color: var(--color-up); }
.giving__status--clearing { color: var(--color-info); }
.giving__status--failed { color: var(--color-down); }
.giving__status--refunded,
.giving__status--partly-refunded { color: var(--color-warn); }

.giving__foot { margin-top: 1rem; font-size: 0.8125rem; color: var(--color-text-secondary); }
</style>
