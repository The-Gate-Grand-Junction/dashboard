/**
 * The info@ mailbox, through the Gmail API as that one account. Gmail stays
 * the real mailbox: the dashboard reads, replies, marks read and archives
 * there, so nothing is lost if the dashboard is down, and replies land in
 * Gmail's Sent like any other.
 *
 * Auth: an OAuth client in a Google Cloud project inside the organization's
 * Workspace (consent screen "Internal"), authorized once as info@ with the
 * gmail.modify scope (scripts/gmail-authorize.mjs prints the refresh token).
 * No service account, no domain-wide delegation.
 *
 * Env: GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN (secret),
 *      INBOX_ADDRESS (e.g. info@thegategj.com; replies are sent from it)
 */

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

export const gmailConfigured = () =>
  Boolean(process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REFRESH_TOKEN);

let cached: { token: string; until: number } | null = null;

/** A short-lived access token from the stored refresh token, reused while it lasts. */
async function accessToken(): Promise<string> {
  if (cached && cached.until > Date.now() + 60_000) return cached.token;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GMAIL_CLIENT_ID!,
      client_secret: process.env.GMAIL_CLIENT_SECRET!,
      refresh_token: process.env.GMAIL_REFRESH_TOKEN!,
      grant_type: 'refresh_token',
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.access_token) {
    // invalid_grant = the refresh token was revoked or the password changed: run the authorize script again
    throw new Error(`Gmail token refresh ${res.status}: ${data?.error ?? 'no detail'}`);
  }
  cached = { token: data.access_token, until: Date.now() + Number(data.expires_in ?? 3600) * 1000 };
  return cached.token;
}

export async function gmail<T = any>(path: string, init: { method?: string; body?: unknown; query?: Record<string, string | string[]> } = {}): Promise<T> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(init.query ?? {})) for (const one of [v].flat()) qs.append(k, one);
  const res = await fetch(`${API}/${path}${qs.size ? `?${qs}` : ''}`, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${await accessToken()}`,
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`Gmail ${path.split('?')[0]} ${res.status}: ${data?.error?.message ?? 'no detail'}`);
  return data as T;
}

// ─── Message parsing ────────────────────────────────────────────────────────

export interface GmailPart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string; attachmentId?: string; size?: number };
  parts?: GmailPart[];
}

export interface GmailMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailPart;
}

export const header = (m: { payload?: GmailPart }, name: string) =>
  m.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';

export const decode = (data = '') => Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
const encode = (text: string) => Buffer.from(text, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** "Jane Doe <jane@x.org>" → { name, email } */
export function parseAddress(raw: string): { name: string; email: string } {
  const m = raw.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1]!.trim(), email: m[2]!.trim() };
  return { name: '', email: raw.trim() };
}

/**
 * partId is the attachment's stable address in its message. Gmail issues a new
 * attachmentId each time a message is fetched, so that can't be used to find
 * it again later.
 */
export interface Attachment { partId: string; attachmentId: string; filename: string; mimeType: string; size: number }

/** The readable bodies and the attachments of a message, walking its MIME tree. */
export function contentOf(part: GmailPart | undefined) {
  let text = '';
  let html = '';
  const attachments: Attachment[] = [];
  const walk = (p?: GmailPart) => {
    if (!p) return;
    if (p.filename && p.body?.attachmentId) {
      attachments.push({ partId: p.partId ?? '', attachmentId: p.body.attachmentId, filename: p.filename, mimeType: p.mimeType ?? 'application/octet-stream', size: p.body.size ?? 0 });
    } else if (p.mimeType === 'text/plain' && p.body?.data && !text) {
      text = decode(p.body.data);
    } else if (p.mimeType === 'text/html' && p.body?.data && !html) {
      html = decode(p.body.data);
    }
    p.parts?.forEach(walk);
  };
  walk(part);
  return { text, html, attachments };
}

// ─── Sending ────────────────────────────────────────────────────────────────

/** RFC 2047 for a header with non-ASCII text (names, subjects). */
const encodeHeader = (value: string) => (/^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`);

/** Strips CR/LF so a value can't add headers of its own. */
const oneLine = (value: string) => value.replace(/[\r\n]+/g, ' ').trim();

/**
 * A plain-text reply in the same Gmail thread, threaded for the recipient's
 * mail app too (In-Reply-To / References), sent from the inbox address.
 */
export async function sendReply(opts: {
  threadId: string;
  to: string;
  subject: string;
  inReplyTo: string;
  references: string;
  text: string;
  fromName: string;
}) {
  const from = process.env.INBOX_ADDRESS;
  if (!from) throw new Error('INBOX_ADDRESS is not set');
  const subject = /^re:/i.test(opts.subject) ? opts.subject : `Re: ${opts.subject}`;
  const lines = [
    `From: ${encodeHeader(oneLine(opts.fromName))} <${from}>`,
    `To: ${oneLine(opts.to)}`,
    `Subject: ${encodeHeader(oneLine(subject))}`,
    ...(opts.inReplyTo ? [`In-Reply-To: ${oneLine(opts.inReplyTo)}`, `References: ${oneLine(`${opts.references} ${opts.inReplyTo}`.trim())}`] : []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(opts.text.replace(/\r?\n/g, '\r\n'), 'utf8').toString('base64').replace(/.{76}/g, '$&\r\n'),
  ];
  return gmail<{ id: string; threadId: string }>('messages/send', {
    method: 'POST',
    body: { raw: encode(lines.join('\r\n')), threadId: opts.threadId },
  });
}
