/** Shapes returned by netlify/functions/inbox.ts (the info@ mailbox). */

export interface Address {
  name: string;
  email: string;
}

export interface ThreadSummary {
  id: string;
  subject: string;
  /** Sender of the latest message */
  from: Address;
  snippet: string;
  /** ms since epoch, latest message */
  date: number;
  count: number;
  unread: boolean;
  hasAttachments: boolean;
}

export interface InboxList {
  configured: boolean;
  inbox?: string;
  threads?: ThreadSummary[];
  nextPageToken?: string | null;
}

export interface MailAttachment {
  /** Stable address in the message (Gmail's attachmentId changes on every fetch) */
  partId: string;
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
}

export interface MailMessage {
  id: string;
  from: Address;
  replyTo: Address | null;
  to: string;
  cc: string;
  date: number;
  /** Sent from the inbox (a reply from the dashboard or Gmail) */
  sent: boolean;
  text: string;
  html: string;
  attachments: MailAttachment[];
}

export interface MailThread {
  id: string;
  subject: string;
  archived: boolean;
  messages: MailMessage[];
}
