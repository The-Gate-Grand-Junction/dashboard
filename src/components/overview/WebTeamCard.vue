<script setup lang="ts">
import config from '@/config/dashboard';
const dev = config.developerName || 'your web developer';
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { HeartHandshake, CalendarDays, Loader2 } from 'lucide-vue-next';
import type { WebTeam } from '@/composables/useOverview';
import { monthName } from '@/composables/useReports';
import { latestNote } from '@/config/maintenance-notes';

/**
 * The work behind the website, on the page the client sees first: this month's
 * maintenance notes (src/config/maintenance-notes.ts) and the next maintenance
 * day on the agency's calendar. The notes don't wait for the calendar, and
 * still show if it can't be reached.
 */
const props = defineProps<{ webTeam: WebTeam | null; state: 'loading' | 'ready' | 'error' | 'none' }>();

const note = latestNote();
const updated = note
  ? new Date(`${note.updated}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
  : '';

const nextVisit = computed(() => {
  const iso = props.webTeam?.nextVisit;
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return 'Today';
  return date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
});
</script>

<template>
  <section class="card team" aria-labelledby="team-title">
    <div class="card__head">
      <h2 id="team-title" class="card__title"><HeartHandshake :size="18" aria-hidden="true" /> From {{ dev }}</h2>
      <RouterLink to="/reports" class="card__link">All reports &rarr;</RouterLink>
    </div>

    <div v-if="note" class="team__note">
      <p class="team__when">{{ monthName(note.month) }} · Updated {{ updated }}</p>
      <ul class="team__done">
        <li v-for="item in note.done" :key="item">{{ item }}</li>
      </ul>
      <template v-if="note.next">
        <h3 class="team__when team__when--next">What's next</h3>
        <p class="team__next">{{ note.next }}</p>
      </template>
    </div>
    <p v-else class="card__empty">
      {{ dev }} adds notes here on what was done on your site and what's planned next.
    </p>

    <p v-if="state === 'loading'" class="card__empty team__loading" role="status">
      <Loader2 :size="16" class="team__spin" aria-hidden="true" /> Loading the next maintenance day…
    </p>
    <p v-else-if="nextVisit" class="team__visit">
      <CalendarDays :size="16" aria-hidden="true" />
      <span><span class="team__visit-label">Next maintenance day</span> {{ nextVisit }}</span>
    </p>
  </section>
</template>

<style scoped>
.team__loading { margin-top: 1rem; display: flex; align-items: center; gap: 0.5rem; }
.team__spin { animation: team-spin 1s linear infinite; }
@keyframes team-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .team__spin { animation: none; } }

.team__note { margin: 0; padding: 0.9rem 1rem; border-radius: var(--border-radius); background-color: var(--color-bg); border-left: 3px solid var(--color-accent); }
.team__when { font-size: 0.6875rem; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; color: var(--color-text-secondary); }
.team__when--next { margin: 0.9rem 0 0; }
.team__done { margin: 0.45rem 0 0; padding-left: 1.1rem; list-style: disc; display: grid; gap: 0.35rem; }
.team__done, .team__next { font-size: 0.9375rem; line-height: 1.5; color: var(--color-text); }
.team__next { margin: 0.35rem 0 0; }
.team__visit {
  display: flex; align-items: center; gap: 0.5rem; margin-top: 1rem; padding-top: 0.9rem; border-top: 1px solid var(--color-border);
  font-size: 0.875rem; font-weight: 600; color: var(--color-text);
}
.team__visit svg { color: var(--color-secondary); flex-shrink: 0; }
.team__visit-label { display: block; font-size: 0.75rem; font-weight: 500; color: var(--color-text-secondary); }
</style>
