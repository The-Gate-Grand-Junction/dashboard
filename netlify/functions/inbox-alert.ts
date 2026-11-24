import { Resend } from 'resend';
import { gmail, gmailConfigured, header, parseAddress, type GmailMessage } from '../lib/gmail';

/**
 * Every 15 minutes: tells the people who answer info@ that new mail is
 * waiting, so they open the dashboard. The alert names the sender and subject
 * only, never the message, so nobody answers from a personal inbox.
 *
 * Gmail itself remembers what was announced: every message in an alerted
 * thread gets the hidden label "Dashboard/Alerted", and the search leaves
 * labelled messages out. No database needed, and a new reply in an old
 * conversation (unread, not yet labelled) is announced like new mail.
 *
 * Env: see ../lib/gmail.ts, plus INBOX_ALERT_EMAILS (comma separated),
 *      RESEND_API_KEY, CONTACT_FROM_EMAIL, DASHBOARD_URL (link in the alert)
 */

const LABEL = 'Dashboard/Alerted';

async function labelId(): Promise<string> {
  const { labels = [] } = await gmail<{ labels?: { id: string; name: string }[] }>('labels');
  const found = labels.find((l) => l.name === LABEL);
  if (found) return found.id;
  const made = await gmail<{ id: string }>('labels', {
    method: 'POST',
    body: { name: LABEL, labelListVisibility: 'labelHide', messageListVisibility: 'hide' },
  });
  return made.id;
}

export default async () => {
  const to = (process.env.INBOX_ALERT_EMAILS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!gmailConfigured() || !to.length || !process.env.RESEND_API_KEY) {
    console.log('Inbox alert skipped: Gmail, INBOX_ALERT_EMAILS or RESEND_API_KEY is not set.');
    return new Response('not configured');
  }

  const alerted = await labelId();
  const { threads = [] } = await gmail<{ threads?: { id: string }[] }>('threads', {
    // Gmail search writes the label's "/" as "-"
    query: { q: `in:inbox is:unread -label:${LABEL.replace('/', '-')}`, maxResults: '20' },
  });
  if (!threads.length) return new Response('nothing new');

  const items = await Promise.all(
    threads.map(async ({ id }) => {
      const t = await gmail<{ messages: GmailMessage[] }>(`threads/${id}`, { query: { format: 'metadata', metadataHeaders: ['From', 'Subject'] } });
      const last = t.messages[t.messages.length - 1]!;
      const from = parseAddress(header(last, 'From'));
      return { id, who: from.name || from.email || 'Someone', subject: header(t.messages[0]!, 'Subject') || '(no subject)' };
    }),
  );

  const link = `${(process.env.DASHBOARD_URL || '').replace(/\/$/, '')}/messages`;
  const lines = items.map((i) => `• ${i.who}: ${i.subject}`);
  const subject = items.length === 1 ? `New message from ${items[0]!.who}` : `${items.length} new messages at info@`;
  const text = `${lines.join('\n')}\n\nRead and reply in the dashboard: ${link}\n\n(Please reply from the dashboard, not from this email.)`;

  const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
    from: process.env.CONTACT_FROM_EMAIL || 'onboarding@resend.dev',
    to,
    subject,
    text,
  });
  if (error) {
    // Not labelled, so the next run tries again
    console.error('Inbox alert failed:', JSON.stringify(error));
    return new Response('send failed', { status: 500 });
  }

  await gmail('messages/batchModify', {
    method: 'POST',
    body: { ids: await messageIds(items.map((i) => i.id)), addLabelIds: [alerted] },
  });
  return new Response(`alerted ${items.length}`);
};

/** batchModify works on messages; the label goes on every message in the alerted threads. */
async function messageIds(threadIds: string[]): Promise<string[]> {
  const all = await Promise.all(
    threadIds.map((id) => gmail<{ messages: { id: string }[] }>(`threads/${id}`, { query: { format: 'minimal' } })),
  );
  return all.flatMap((t) => t.messages.map((m) => m.id));
}

export const config = { schedule: '*/15 * * * *' };
