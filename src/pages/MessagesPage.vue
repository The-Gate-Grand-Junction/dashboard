<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ArrowLeft, Archive, ArchiveRestore, Mail, MailOpen, Paperclip, RefreshCw, Send, Download } from 'lucide-vue-next';
import DashboardLayout from '@/components/layout/DashboardLayout.vue';
import MailBody from '@/components/messages/MailBody.vue';
import { useAuthToken } from '@/composables/useAuthToken';
import { apiFetch } from '@/composables/useApi';
import type { InboxList, MailAttachment, MailThread, ThreadSummary } from '@/types/inbox';

// The info@ mailbox (netlify/functions/inbox.ts). Gmail stays the real
// mailbox: everything done here (read, reply, archive) happens there too.
const FN = '/.netlify/functions/inbox';
const authToken = useAuthToken();
const route = useRoute();
const router = useRouter();

// ─── Inbox list ─────────────────────────────────────────────────────────────
const listLoading = ref(true);
const listError = ref<string | null>(null);
const configured = ref(true);
const inbox = ref('');
const threads = ref<ThreadSummary[]>([]);
const nextPageToken = ref<string | null>(null);
const loadingMore = ref(false);

async function loadList(more = false) {
  if (more) loadingMore.value = true;
  else listLoading.value = true;
  listError.value = null;
  try {
    const qs = more && nextPageToken.value ? `?pageToken=${encodeURIComponent(nextPageToken.value)}` : '';
    const data = await apiFetch<InboxList>(FN + qs, { token: await authToken() });
    configured.value = data.configured;
    inbox.value = data.inbox ?? '';
    threads.value = more ? [...threads.value, ...(data.threads ?? [])] : data.threads ?? [];
    nextPageToken.value = data.nextPageToken ?? null;
  } catch (err) {
    listError.value = err instanceof Error ? err.message : 'The inbox could not be loaded.';
  } finally {
    listLoading.value = false;
    loadingMore.value = false;
  }
}

const unreadCount = computed(() => threads.value.filter((t) => t.unread).length);
const fromUs = (email: string) => Boolean(inbox.value) && email.toLowerCase() === inbox.value.toLowerCase();

// ─── One conversation (?t=<id> in the address, so Back works) ───────────────
const selectedId = computed(() => (typeof route.query.t === 'string' ? route.query.t : null));
const thread = ref<MailThread | null>(null);
const threadLoading = ref(false);
const threadError = ref<string | null>(null);

function open(id: string) {
  router.push({ query: { t: id } });
}
function close() {
  router.push({ query: {} });
}

async function loadThread(id: string) {
  threadLoading.value = true;
  threadError.value = null;
  thread.value = null;
  replyText.value = '';
  replyError.value = null;
  replySent.value = false;
  try {
    const data = await apiFetch<{ thread: MailThread }>(`${FN}?thread=${encodeURIComponent(id)}`, { token: await authToken() });
    thread.value = data.thread;
    // Opening it reads it, as in Gmail
    const row = threads.value.find((t) => t.id === id);
    if (row?.unread) {
      row.unread = false;
      act('read', id, false);
    }
  } catch (err) {
    threadError.value = err instanceof Error ? err.message : 'This conversation could not be loaded.';
  } finally {
    threadLoading.value = false;
  }
}

watch(selectedId, (id) => (id ? loadThread(id) : (thread.value = null)));

// ─── Actions ────────────────────────────────────────────────────────────────
const notice = ref<{ text: string; undo?: () => void } | null>(null);

async function act(action: 'read' | 'unread' | 'archive' | 'unarchive', threadId: string, report = true) {
  try {
    await apiFetch(FN, { method: 'POST', token: await authToken(), body: JSON.stringify({ action, threadId }) });
    return true;
  } catch (err) {
    if (report) notice.value = { text: err instanceof Error ? err.message : 'That didn\'t work. Please try again.' };
    return false;
  }
}

async function markUnread() {
  const id = thread.value?.id;
  if (!id || !(await act('unread', id))) return;
  const row = threads.value.find((t) => t.id === id);
  if (row) row.unread = true;
  close();
}

async function archive() {
  const id = thread.value?.id;
  if (!id || !(await act('archive', id))) return;
  const index = threads.value.findIndex((t) => t.id === id);
  const [row] = index >= 0 ? threads.value.splice(index, 1) : [];
  close();
  notice.value = {
    text: 'Conversation archived. It stays in Gmail under All Mail.',
    undo: async () => {
      notice.value = null;
      if (await act('unarchive', id)) {
        if (row) threads.value.splice(Math.max(0, index), 0, row);
        else loadList();
      }
    },
  };
}

async function moveToInbox() {
  const id = thread.value?.id;
  if (!id || !(await act('unarchive', id))) return;
  if (thread.value) thread.value.archived = false;
  loadList();
}

// ─── Reply ──────────────────────────────────────────────────────────────────
const replyText = ref('');
const sending = ref(false);
const replyError = ref<string | null>(null);
const replySent = ref(false);

/** Who the reply goes to: the latest message someone else sent (the server decides the same way). */
const replyTo = computed(() => {
  const msgs = thread.value?.messages ?? [];
  const theirs = [...msgs].reverse().find((m) => !m.sent) ?? msgs[msgs.length - 1];
  const who = theirs?.replyTo ?? theirs?.from;
  return who ? who.name || who.email : '';
});

async function sendReply() {
  const id = thread.value?.id;
  const text = replyText.value.trim();
  if (!id || !text || sending.value) return;
  sending.value = true;
  replyError.value = null;
  try {
    await apiFetch(FN, { method: 'POST', token: await authToken(), body: JSON.stringify({ action: 'reply', threadId: id, text }) });
    replyText.value = '';
    replySent.value = true;
    await loadThread(id);
    replySent.value = true;
    loadList();
  } catch (err) {
    replyError.value = err instanceof Error ? err.message : 'The reply could not be sent. Please try again.';
  } finally {
    sending.value = false;
  }
}

// ─── Attachments: fetched with the sign-in, then saved ──────────────────────
const downloading = ref<string | null>(null);
async function download(messageId: string, a: MailAttachment) {
  if (!thread.value) return;
  downloading.value = a.attachmentId;
  try {
    const qs = new URLSearchParams({ thread: thread.value.id, message: messageId, attachment: a.attachmentId });
    const res = await fetch(`${FN}?${qs}`, { headers: { Authorization: `Bearer ${await authToken()}` } });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new Error(data?.error || 'The file could not be downloaded.');
    }
    const url = URL.createObjectURL(await res.blob());
    const link = Object.assign(document.createElement('a'), { href: url, download: a.filename });
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } catch (err) {
    notice.value = { text: err instanceof Error ? err.message : 'The file could not be downloaded.' };
  } finally {
    downloading.value = null;
  }
}

// ─── Formatting ─────────────────────────────────────────────────────────────
function listDate(ms: number) {
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
const fullDate = (ms: number) =>
  new Date(ms).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

onMounted(async () => {
  await loadList();
  if (selectedId.value) loadThread(selectedId.value);
});
</script>

<template>
  <DashboardLayout page-title="Messages">
    <div class="msgs" :class="{ 'msgs--reading': selectedId }">
      <div v-if="notice" class="msgs__notice" role="status">
        <span>{{ notice.text }}</span>
        <button v-if="notice.undo" type="button" class="msgs__link-btn" @click="notice.undo">Undo</button>
        <button type="button" class="msgs__link-btn" @click="notice = null">Dismiss</button>
      </div>

      <div v-if="!listLoading && !configured" class="card msgs__empty-state">
        <p class="msgs__empty-title">Messages isn't connected yet</p>
        <p>Once the {{ inbox || 'info@' }} mailbox is connected, its email shows up here to read and answer.</p>
      </div>

      <div v-else class="msgs__panes">
        <!-- Inbox list -->
        <section class="card msgs__list" aria-labelledby="inbox-title">
          <div class="card__head msgs__list-head">
            <h2 id="inbox-title" class="card__title">
              Inbox
              <span v-if="unreadCount" class="msgs__count">{{ unreadCount }} unread</span>
            </h2>
            <button type="button" class="msgs__icon-btn" :disabled="listLoading" @click="loadList()">
              <RefreshCw :size="15" aria-hidden="true" :class="{ 'msgs__spin': listLoading }" /><span class="sr-only">Refresh</span>
            </button>
          </div>
          <p v-if="inbox" class="msgs__inbox-address">{{ inbox }}</p>

          <div v-if="listLoading && !threads.length" class="msgs__skeletons">
            <div v-for="n in 5" :key="n" class="msgs__skeleton"></div>
          </div>
          <div v-else-if="listError" class="msgs__error">
            <p>{{ listError }}</p>
            <button type="button" class="msgs__btn" @click="loadList()"><RefreshCw :size="14" aria-hidden="true" /> Try again</button>
          </div>
          <p v-else-if="!threads.length" class="card__empty">The inbox is empty. New email to {{ inbox || 'info@' }} appears here.</p>

          <ul v-else class="msgs__rows">
            <li v-for="t in threads" :key="t.id">
              <button
                type="button"
                class="msgs__row"
                :class="{ 'msgs__row--unread': t.unread, 'msgs__row--active': t.id === selectedId }"
                :aria-current="t.id === selectedId ? 'true' : undefined"
                @click="open(t.id)"
              >
                <span class="msgs__row-top">
                  <span class="msgs__row-from">
                    <span v-if="t.unread" class="msgs__dot" aria-hidden="true"></span>
                    <span v-if="t.unread" class="sr-only">Unread: </span>
                    {{ fromUs(t.from.email) ? 'You replied' : t.from.name || t.from.email }}
                    <span v-if="t.count > 1" class="msgs__row-n">{{ t.count }}</span>
                  </span>
                  <span class="msgs__row-date">{{ listDate(t.date) }}</span>
                </span>
                <span class="msgs__row-subject">
                  <Paperclip v-if="t.hasAttachments" :size="13" aria-label="Has attachments" />{{ t.subject }}
                </span>
                <span class="msgs__row-snippet">{{ t.snippet }}</span>
              </button>
            </li>
          </ul>
          <button v-if="nextPageToken" type="button" class="msgs__btn msgs__more" :disabled="loadingMore" @click="loadList(true)">
            {{ loadingMore ? 'Loading…' : 'Show older' }}
          </button>
        </section>

        <!-- Conversation -->
        <section class="card msgs__thread" aria-live="polite">
          <p v-if="!selectedId" class="msgs__placeholder"><Mail :size="28" aria-hidden="true" />Choose a conversation to read it.</p>

          <template v-else>
            <button type="button" class="msgs__back" @click="close"><ArrowLeft :size="16" aria-hidden="true" /> Inbox</button>

            <div v-if="threadLoading" class="msgs__skeletons"><div class="msgs__skeleton msgs__skeleton--tall"></div></div>
            <div v-else-if="threadError" class="msgs__error">
              <p>{{ threadError }}</p>
              <button type="button" class="msgs__btn" @click="loadThread(selectedId!)"><RefreshCw :size="14" aria-hidden="true" /> Try again</button>
            </div>

            <template v-else-if="thread">
              <div class="msgs__thread-head">
                <h2 class="msgs__subject">{{ thread.subject }}</h2>
                <div class="msgs__actions">
                  <button type="button" class="msgs__btn" @click="markUnread"><MailOpen :size="14" aria-hidden="true" /> Mark unread</button>
                  <button v-if="!thread.archived" type="button" class="msgs__btn" @click="archive"><Archive :size="14" aria-hidden="true" /> Archive</button>
                  <button v-else type="button" class="msgs__btn" @click="moveToInbox"><ArchiveRestore :size="14" aria-hidden="true" /> Move to inbox</button>
                </div>
              </div>

              <article v-for="m in thread.messages" :key="m.id" class="msgs__message" :class="{ 'msgs__message--sent': m.sent }">
                <header class="msgs__message-head">
                  <p class="msgs__message-from">
                    <strong>{{ m.sent ? `${m.from.name || 'The Gate'} (sent)` : m.from.name || m.from.email }}</strong>
                    <span v-if="m.from.name && !m.sent" class="msgs__message-email">{{ m.from.email }}</span>
                  </p>
                  <p class="msgs__message-date">{{ fullDate(m.date) }}</p>
                  <p class="msgs__message-to">To: {{ m.to }}<template v-if="m.cc"> · Cc: {{ m.cc }}</template></p>
                </header>
                <MailBody :html="m.html" :text="m.text" />
                <ul v-if="m.attachments.length" class="msgs__files">
                  <li v-for="a in m.attachments" :key="a.attachmentId">
                    <button type="button" class="msgs__file" :disabled="downloading === a.attachmentId" @click="download(m.id, a)">
                      <Download :size="14" aria-hidden="true" />
                      <span class="msgs__file-name">{{ a.filename }}</span>
                      <span class="msgs__file-size">{{ downloading === a.attachmentId ? 'Downloading…' : size(a.size) }}</span>
                    </button>
                  </li>
                </ul>
              </article>

              <form class="msgs__reply" @submit.prevent="sendReply">
                <label for="reply" class="msgs__reply-label">Reply to {{ replyTo }}</label>
                <textarea
                  id="reply"
                  v-model="replyText"
                  rows="6"
                  class="msgs__reply-box"
                  :disabled="sending"
                  placeholder="Write your reply…"
                  @input="replySent = false"
                ></textarea>
                <p class="msgs__reply-hint">Sent from {{ inbox || 'info@' }} and saved in its Sent folder. Sign it with your name so they know who wrote.</p>
                <p v-if="replyError" class="msgs__reply-error" role="alert">{{ replyError }}</p>
                <p v-if="replySent" class="msgs__reply-ok" role="status">Reply sent.</p>
                <button type="submit" class="msgs__send" :disabled="sending || !replyText.trim()">
                  <Send :size="14" aria-hidden="true" /> {{ sending ? 'Sending…' : 'Send reply' }}
                </button>
              </form>
            </template>
          </template>
        </section>
      </div>
    </div>
  </DashboardLayout>
</template>

<style scoped>
.msgs { display: grid; gap: 1rem; }

.msgs__notice {
  display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1rem; padding: 0.75rem 1rem;
  border-left: 3px solid var(--color-info); background-color: var(--color-surface);
  font-size: 0.875rem; color: var(--color-text);
}
.msgs__link-btn { background: none; border: none; padding: 0; font-weight: 600; color: var(--color-primary); cursor: pointer; text-decoration: underline; }

.msgs__empty-state { display: grid; gap: 0.5rem; color: var(--color-text-secondary); }
.msgs__empty-title { font-weight: 600; color: var(--color-text); }

/* Two panes from 1024px; below that, the list or the conversation */
.msgs__panes { display: grid; gap: 1rem; align-items: start; }
@media (min-width: 1024px) {
  .msgs__panes { grid-template-columns: minmax(18rem, 24rem) 1fr; }
  .msgs__list { position: sticky; top: 1rem; max-height: calc(100vh - 7rem); overflow-y: auto; }
  .msgs__back { display: none !important; }
}
@media (max-width: 1023px) {
  .msgs--reading .msgs__list,
  .msgs:not(.msgs--reading) .msgs__thread { display: none; }
}

.msgs__list { padding: 1rem 0 0.5rem; }
.msgs__list-head { padding: 0 1rem; margin-bottom: 0.25rem; align-items: center; }
.msgs__count { font-size: 0.75rem; font-weight: 600; color: var(--color-primary); }
.msgs__inbox-address { padding: 0 1rem 0.75rem; font-size: 0.8125rem; color: var(--color-text-secondary); border-bottom: 1px solid var(--color-border); }
.msgs__list > .card__empty, .msgs__list > .msgs__error, .msgs__list > .msgs__skeletons { padding: 1rem; }

.msgs__rows { list-style: none; margin: 0; padding: 0; }
.msgs__row {
  display: grid; gap: 0.125rem; width: 100%; padding: 0.75rem 1rem; text-align: left;
  background: none; border: none; border-bottom: 1px solid var(--color-border); border-left: 3px solid transparent;
  color: var(--color-text); cursor: pointer; font: inherit;
}
.msgs__row:hover { background-color: var(--color-bg); }
.msgs__row:focus-visible { outline: 2px solid var(--color-primary); outline-offset: -2px; }
.msgs__row--active { border-left-color: var(--color-primary); background-color: var(--color-bg); }
.msgs__row-top { display: flex; justify-content: space-between; gap: 0.5rem; font-size: 0.875rem; }
.msgs__row-from { display: flex; align-items: center; gap: 0.375rem; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msgs__row-n { font-size: 0.75rem; color: var(--color-text-secondary); }
.msgs__row-date { flex: none; font-size: 0.75rem; color: var(--color-text-secondary); }
.msgs__row-subject { display: flex; align-items: center; gap: 0.25rem; font-size: 0.875rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msgs__row-snippet { font-size: 0.8125rem; color: var(--color-text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msgs__row--unread .msgs__row-from, .msgs__row--unread .msgs__row-subject { font-weight: 700; }
.msgs__dot { flex: none; width: 0.5rem; height: 0.5rem; border-radius: 50%; background-color: var(--color-primary); }
.msgs__more { margin: 0.75rem 1rem 0.5rem; }

.msgs__placeholder { display: grid; justify-items: center; gap: 0.5rem; padding: 4rem 1rem; color: var(--color-text-secondary); }

.msgs__back {
  display: inline-flex; align-items: center; gap: 0.375rem; margin-bottom: 1rem; padding: 0;
  background: none; border: none; font-weight: 600; color: var(--color-primary); cursor: pointer;
}
.msgs__thread-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 0.75rem; margin-bottom: 1rem; }
.msgs__subject { font-family: var(--font-body); font-size: 1.25rem; font-weight: 600; line-height: 1.3; color: var(--color-text); overflow-wrap: anywhere; }
.msgs__actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }

.msgs__btn, .msgs__icon-btn {
  display: inline-flex; align-items: center; gap: 0.375rem; padding: 0.4375rem 0.75rem;
  border: 1px solid var(--color-border); border-radius: var(--border-radius);
  background: none; color: var(--color-text); font-size: 0.8125rem; font-weight: 600; cursor: pointer;
}
.msgs__icon-btn { padding: 0.375rem; }
.msgs__btn:hover, .msgs__icon-btn:hover { border-color: var(--color-primary); }
.msgs__btn:disabled, .msgs__icon-btn:disabled { opacity: 0.6; cursor: default; }
.msgs__spin { animation: msgs-spin 1s linear infinite; }
@keyframes msgs-spin { to { transform: rotate(360deg); } }

.msgs__message { padding: 1rem 0; border-top: 1px solid var(--color-border); }
.msgs__message--sent .msgs__message-head { border-left: 3px solid var(--color-primary); padding-left: 0.625rem; }
.msgs__message-head { display: grid; grid-template-columns: 1fr auto; gap: 0.125rem 1rem; margin-bottom: 0.75rem; }
.msgs__message-from { font-size: 0.9375rem; color: var(--color-text); overflow-wrap: anywhere; }
.msgs__message-email { margin-left: 0.375rem; font-size: 0.8125rem; color: var(--color-text-secondary); }
.msgs__message-date { font-size: 0.75rem; color: var(--color-text-secondary); white-space: nowrap; }
.msgs__message-to { grid-column: 1 / -1; font-size: 0.75rem; color: var(--color-text-secondary); overflow-wrap: anywhere; }
@media (max-width: 639px) {
  .msgs__message-head { grid-template-columns: 1fr; }
}

.msgs__files { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 0.75rem 0 0; padding: 0; list-style: none; }
.msgs__file {
  display: inline-flex; align-items: center; gap: 0.375rem; max-width: 100%; padding: 0.4375rem 0.75rem;
  border: 1px solid var(--color-border); background-color: var(--color-bg); color: var(--color-text);
  font-size: 0.8125rem; cursor: pointer;
}
.msgs__file:hover { border-color: var(--color-primary); }
.msgs__file-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msgs__file-size { flex: none; color: var(--color-text-secondary); }

.msgs__reply { display: grid; gap: 0.5rem; padding-top: 1rem; border-top: 1px solid var(--color-border); }
.msgs__reply-label { font-weight: 600; font-size: 0.9375rem; color: var(--color-text); }
.msgs__reply-box {
  width: 100%; padding: 0.75rem; resize: vertical; min-height: 8rem;
  border: 1px solid var(--color-border); border-radius: var(--border-radius);
  background-color: var(--color-bg); color: var(--color-text); font: inherit; font-size: 0.9375rem; line-height: 1.5;
}
.msgs__reply-box:focus { outline: 2px solid var(--color-primary); outline-offset: 1px; }
.msgs__reply-hint { font-size: 0.8125rem; color: var(--color-text-secondary); }
.msgs__reply-error { font-size: 0.875rem; color: var(--color-down); }
.msgs__reply-ok { font-size: 0.875rem; color: var(--color-up); font-weight: 600; }
.msgs__send {
  justify-self: start; display: inline-flex; align-items: center; gap: 0.375rem; padding: 0.625rem 1.125rem;
  border: none; border-radius: var(--border-radius); background-color: var(--color-primary); color: var(--color-on-primary);
  font-weight: 600; cursor: pointer;
}
.msgs__send:disabled { opacity: 0.55; cursor: default; }

.msgs__error { display: grid; gap: 0.5rem; justify-items: start; font-size: 0.875rem; color: var(--color-text-secondary); }
.msgs__skeletons { display: grid; gap: 0.5rem; }
.msgs__skeleton { height: 3.75rem; background-color: var(--color-border); opacity: 0.5; }
.msgs__skeleton--tall { height: 16rem; }
</style>
