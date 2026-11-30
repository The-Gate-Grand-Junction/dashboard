import { requireUser } from '../lib/auth';
import { contentOf, gmail, gmailConfigured, header, parseAddress, sendReply, type GmailMessage } from '../lib/gmail';

/**
 * The Messages page: the info@ inbox (see ../lib/gmail.ts). One function,
 * routed by method and `action`:
 *
 *   GET  ?pageToken=…            inbox threads, newest first (25 a page)
 *   GET  ?thread=<id>            one conversation, every message in full
 *   GET  ?thread=<id>&message=<id>&part=<partId>   one attachment, as a download
 *   POST { action: 'reply', threadId, text }          reply to the latest message
 *   POST { action: 'read' | 'unread' | 'archive' | 'unarchive', threadId }
 *
 * Every call needs a signed-in, allowlisted user (requireUser). The mailbox's
 * own address is fixed in env; nothing in a request can point it elsewhere.
 *
 * Env: see ../lib/gmail.ts
 */

const reply = (statusCode: number, body: unknown) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body),
});

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const PAGE = 25;
/** Netlify caps a function response near 6 MB; base64 adds a third. */
const MAX_ATTACHMENT = 4 * 1024 * 1024;

interface Event {
  httpMethod: string;
  headers: Record<string, string>;
  queryStringParameters: Record<string, string> | null;
  body: string | null;
}

/** Gmail's snippets come HTML-escaped ("don&#39;t"); the page shows them as text. */
const entities = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    // Invisible padding marketing mail puts after its preview text
    .replace(/[\u00AD\u034F\u200B-\u200F\u2060\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

async function listThreads(pageToken?: string) {
  const list = await gmail<{ threads?: { id: string }[]; nextPageToken?: string; resultSizeEstimate?: number }>('threads', {
    query: { labelIds: 'INBOX', maxResults: String(PAGE), ...(pageToken ? { pageToken } : {}) },
  });
  const threads = await Promise.all(
    (list.threads ?? []).map(async ({ id }) => {
      const t = await gmail<{ id: string; messages: GmailMessage[] }>(`threads/${id}`, {
        query: { format: 'metadata', metadataHeaders: ['From', 'Subject', 'Date'] },
      });
      const first = t.messages[0]!;
      const last = t.messages[t.messages.length - 1]!;
      const from = parseAddress(header(last, 'From'));
      return {
        id: t.id,
        subject: header(first, 'Subject') || '(no subject)',
        from,
        snippet: entities(last.snippet ?? ''),
        date: Number(last.internalDate ?? 0),
        count: t.messages.length,
        unread: t.messages.some((m) => m.labelIds?.includes('UNREAD')),
        // The metadata format leaves out the parts; mail with attachments is multipart/mixed
        hasAttachments: t.messages.some((m) => m.payload?.mimeType === 'multipart/mixed'),
      };
    }),
  );
  return { threads, nextPageToken: list.nextPageToken ?? null };
}

async function getThread(id: string) {
  const t = await gmail<{ id: string; messages: GmailMessage[] }>(`threads/${id}`, { query: { format: 'full' } });
  const inbox = (process.env.INBOX_ADDRESS || '').toLowerCase();
  return {
    id: t.id,
    subject: header(t.messages[0]!, 'Subject') || '(no subject)',
    archived: !t.messages.some((m) => m.labelIds?.includes('INBOX')),
    messages: t.messages.map((m) => {
      const from = parseAddress(header(m, 'From'));
      return {
        id: m.id,
        from,
        // The website's form sends from a no-reply address with the visitor as Reply-To
        replyTo: header(m, 'Reply-To') ? parseAddress(header(m, 'Reply-To')) : null,
        to: header(m, 'To'),
        cc: header(m, 'Cc'),
        date: Number(m.internalDate ?? 0),
        sent: from.email.toLowerCase() === inbox || Boolean(m.labelIds?.includes('SENT')),
        ...contentOf(m.payload),
      };
    }),
  };
}

async function getAttachment(messageId: string, partId: string, threadId: string) {
  // Look the attachment up in its message, for its real name and type
  const m = await gmail<GmailMessage>(`messages/${messageId}`, { query: { format: 'full' } });
  if (m.threadId !== threadId) return null;
  const meta = contentOf(m.payload).attachments.find((a) => a.partId === partId);
  if (!meta) return null;
  if (meta.size > MAX_ATTACHMENT) return { tooLarge: true as const, meta };
  // The attachmentId from this same fetch: Gmail changes it on every fetch
  const data = await gmail<{ data: string }>(`messages/${messageId}/attachments/${meta.attachmentId}`);
  return { tooLarge: false as const, meta, base64: data.data.replace(/-/g, '+').replace(/_/g, '/') };
}

/** Replies go to Reply-To when the sender set one (the website's form does), else to the sender. */
async function replyTo(threadId: string, text: string, signedInAs: string) {
  const t = await gmail<{ messages: GmailMessage[] }>(`threads/${threadId}`, {
    query: { format: 'metadata', metadataHeaders: ['From', 'Reply-To', 'Subject', 'Message-ID', 'References'] },
  });
  const inbox = (process.env.INBOX_ADDRESS || '').toLowerCase();
  // Answer the latest message someone else sent, not our own earlier reply
  const theirs = [...t.messages].reverse().find((m) => parseAddress(header(m, 'From')).email.toLowerCase() !== inbox) ?? t.messages[t.messages.length - 1]!;
  const to = header(theirs, 'Reply-To') || header(theirs, 'From');
  if (!to) throw new Error('No address to reply to');
  const sent = await sendReply({
    threadId,
    to,
    subject: header(t.messages[0]!, 'Subject') || '(no subject)',
    inReplyTo: header(theirs, 'Message-ID'),
    references: header(theirs, 'References'),
    text,
    fromName: process.env.INBOX_FROM_NAME || 'The Gate',
  });
  console.log(`Reply sent in thread ${threadId} by ${signedInAs}`);
  // Answered, so it no longer counts as unread
  await gmail(`threads/${threadId}/modify`, { method: 'POST', body: { removeLabelIds: ['UNREAD'] } });
  return sent;
}

const LABEL_CHANGES: Record<string, { addLabelIds?: string[]; removeLabelIds?: string[] }> = {
  read: { removeLabelIds: ['UNREAD'] },
  unread: { addLabelIds: ['UNREAD'] },
  archive: { removeLabelIds: ['INBOX'] },
  unarchive: { addLabelIds: ['INBOX'] },
};

export async function handler(event: Event) {
  const auth = await requireUser(event);
  if ('statusCode' in auth) return auth;
  if (!gmailConfigured()) return reply(200, { configured: false });

  try {
    if (event.httpMethod === 'GET') {
      const q = event.queryStringParameters ?? {};
      if (q.thread) {
        if (!ID.test(q.thread)) return reply(400, { error: 'Bad conversation id.' });
        if (q.part) {
          if (!q.message || !ID.test(q.message) || !/^[0-9.]{1,32}$/.test(q.part)) return reply(400, { error: 'Bad attachment id.' });
          const file = await getAttachment(q.message, q.part, q.thread);
          if (!file) return reply(404, { error: 'Attachment not found.' });
          if (file.tooLarge) return reply(413, { error: 'This file is too large to open here. Open it in Gmail instead.' });
          const safeName = file.meta.filename.replace(/["\\\r\n]/g, '_');
          return {
            statusCode: 200,
            headers: {
              'Content-Type': file.meta.mimeType,
              // Always a download: an attached HTML file must never render on the dashboard's origin
              'Content-Disposition': `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(file.meta.filename)}`,
              'X-Content-Type-Options': 'nosniff',
              'Cache-Control': 'no-store',
            },
            body: file.base64,
            isBase64Encoded: true,
          };
        }
        return reply(200, { configured: true, thread: await getThread(q.thread) });
      }
      const pageToken = q.pageToken && /^[A-Za-z0-9_-]{1,256}$/.test(q.pageToken) ? q.pageToken : undefined;
      return reply(200, { configured: true, inbox: process.env.INBOX_ADDRESS ?? '', ...(await listThreads(pageToken)) });
    }

    if (event.httpMethod === 'POST') {
      let body: { action?: unknown; threadId?: unknown; text?: unknown };
      try {
        body = JSON.parse(event.body || '{}');
      } catch {
        return reply(400, { error: 'Malformed request.' });
      }
      const threadId = String(body.threadId ?? '');
      if (!ID.test(threadId)) return reply(400, { error: 'Bad conversation id.' });

      if (body.action === 'reply') {
        const text = String(body.text ?? '').trim();
        if (!text) return reply(400, { error: 'Please write a reply first.' });
        if (text.length > 20_000) return reply(400, { error: 'That reply is too long.' });
        await replyTo(threadId, text, auth.email ?? auth.sub);
        return reply(200, { ok: true });
      }
      const change = LABEL_CHANGES[String(body.action)];
      if (!change) return reply(400, { error: 'Unknown action.' });
      await gmail(`threads/${threadId}/modify`, { method: 'POST', body: change });
      return reply(200, { ok: true });
    }

    return reply(405, { error: 'Method not allowed' });
  } catch (err) {
    console.error('inbox failed:', err instanceof Error ? err.message : err);
    return reply(502, { error: 'The inbox could not be reached just now. Please try again.' });
  }
}
