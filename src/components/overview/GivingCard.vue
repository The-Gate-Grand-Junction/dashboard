<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { RouterLink } from 'vue-router';
import { HandHeart } from 'lucide-vue-next';
import { useAuthToken } from '@/composables/useAuthToken';
import { apiFetch } from '@/composables/useApi';
import { money, type Giving } from '@/types/giving';

// Giving at a glance on the Overview; the full list is on /giving.
const authToken = useAuthToken();
const state = ref<'loading' | 'ready' | 'error'>('loading');
const data = ref<Giving | null>(null);

onMounted(async () => {
  try {
    data.value = await apiFetch<Giving>('/.netlify/functions/giving', { token: await authToken() });
    state.value = 'ready';
  } catch {
    state.value = 'error';
  }
});

const monthName = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date());
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const day = (s: number) =>
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: data.value?.timeZone }).format(s * 1000);
</script>

<template>
  <!-- Hidden until the page is connected to Stripe -->
  <section v-if="state !== 'ready' || data?.configured" class="card" aria-labelledby="giving-title">
    <div class="card__head">
      <h2 id="giving-title" class="card__title"><HandHeart :size="18" aria-hidden="true" /> Giving</h2>
      <RouterLink to="/giving" class="card__link">All gifts &rarr;</RouterLink>
    </div>

    <p v-if="state === 'loading'" class="card__empty" role="status">Loading…</p>
    <p v-else-if="state === 'error'" class="card__empty">Giving couldn't be loaded just now.</p>

    <template v-else-if="data">
      <dl class="gcard__stats">
        <div>
          <dt>{{ monthName }}</dt>
          <dd>{{ money(data.month?.gross ?? 0) }}</dd>
          <p>{{ plural(data.month?.count ?? 0, 'gift', 'gifts') }}</p>
        </div>
        <div>
          <dt>This year</dt>
          <dd>{{ money(data.year?.gross ?? 0) }}</dd>
          <p>{{ plural(data.year?.count ?? 0, 'gift', 'gifts') }}</p>
        </div>
        <div>
          <dt>Monthly partners</dt>
          <dd>{{ data.monthlyPartners?.count ?? 0 }}</dd>
          <p>{{ data.monthlyPartners?.count ? `${money(data.monthlyPartners.perMonth)} a month` : 'None yet' }}</p>
        </div>
      </dl>

      <p v-if="!data.gifts?.length" class="card__empty">No gifts yet. Gifts made on the website's Donate page will appear here.</p>
      <ul v-else class="gcard__recent">
        <li v-for="g in data.gifts.slice(0, 3)" :key="g.id">
          <span class="gcard__who">{{ g.name || 'Anonymous' }}</span>
          <span class="gcard__meta">{{ day(g.created) }} · {{ g.monthly ? 'Monthly' : 'One-time' }}<template v-if="g.status === 'clearing'"> · clearing</template></span>
          <span class="gcard__amount">{{ money(g.amount) }}</span>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
.gcard__stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.75rem; margin-bottom: 1rem; }
.gcard__stats dt { font-size: 0.75rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: var(--color-text-secondary); }
.gcard__stats dd {
  margin: 0.25rem 0 0; font-family: var(--font-heading); font-weight: 400; letter-spacing: 0.02em; line-height: 1;
  font-size: clamp(1.75rem, 1.4rem + 1vw, 2.25rem); color: var(--color-text);
}
.gcard__stats p { margin-top: 0.25rem; font-size: 0.8125rem; color: var(--color-text-secondary); }

.gcard__recent { list-style: none; border-top: 1px solid var(--color-border); }
.gcard__recent li {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 1rem; padding: 0.625rem 0.25rem;
  border-bottom: 1px solid var(--color-border);
}
.gcard__recent li:last-child { border-bottom: none; }
.gcard__who { font-weight: 600; color: var(--color-text); overflow-wrap: anywhere; }
.gcard__meta { grid-column: 1; font-size: 0.8125rem; color: var(--color-text-secondary); }
.gcard__amount { grid-column: 2; grid-row: 1 / span 2; align-self: center; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--color-text); }

@media (max-width: 480px) {
  .gcard__stats { grid-template-columns: 1fr 1fr; }
}
</style>
