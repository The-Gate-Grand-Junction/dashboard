<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';

/**
 * One email's body. HTML mail is shown in a sandboxed frame:
 *  - no allow-scripts: nothing in an email can run code. allow-same-origin is
 *    there only so this page can measure the content's height; without
 *    scripts it gives the email nothing.
 *  - its own CSP: images (https, inline) and inline styles only, so no
 *    scripts, frames, forms or fonts from elsewhere.
 *  - links open in a new tab (base target), and the frame can't navigate the
 *    dashboard (no allow-top-navigation). The dashboard's own frame-src keeps
 *    the frame itself from loading another site.
 * Plain-text mail is shown as text.
 */
const props = defineProps<{ html: string; text: string }>();

const frame = ref<HTMLIFrameElement | null>(null);
const height = ref(120);
let observer: ResizeObserver | null = null;

const doc = computed(
  () => `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data: cid:; style-src 'unsafe-inline'">
<meta name="referrer" content="no-referrer">
<base target="_blank">
<style>
  html { color-scheme: light; }
  body { margin: 0; padding: 1rem; background: #fff; color: #1f1f1f; font: 15px/1.5 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; overflow-wrap: anywhere; }
  img { max-width: 100%; height: auto; }
  table { max-width: 100%; }
  blockquote { margin: 0.5rem 0 0.5rem 0.25rem; padding-left: 0.75rem; border-left: 2px solid #ccc; color: #555; }
</style></head><body>${props.html}</body></html>`,
);

function measure() {
  const d = frame.value?.contentDocument;
  if (!d?.documentElement) return;
  height.value = Math.max(80, d.documentElement.scrollHeight);
}

function onLoad() {
  measure();
  observer?.disconnect();
  const body = frame.value?.contentDocument?.body;
  if (body && 'ResizeObserver' in window) {
    observer = new ResizeObserver(measure);
    observer.observe(body);
  }
}

onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <iframe
    v-if="html"
    ref="frame"
    class="mail-body__frame"
    title="Email message"
    sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
    referrerpolicy="no-referrer"
    :srcdoc="doc"
    :style="{ height: `${height}px` }"
    @load="onLoad"
  ></iframe>
  <div v-else class="mail-body__text">{{ text || '(This message has no text.)' }}</div>
</template>

<style scoped>
.mail-body__frame { display: block; width: 100%; border: 1px solid var(--color-border); background: #fff; }
.mail-body__text {
  white-space: pre-wrap; overflow-wrap: anywhere;
  font-size: 0.9375rem; line-height: 1.6; color: var(--color-text);
}
</style>
