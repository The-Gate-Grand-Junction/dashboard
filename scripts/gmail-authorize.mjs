#!/usr/bin/env node
/**
 * One-time: connects the dashboard to the info@ mailbox and prints the
 * refresh token for GMAIL_REFRESH_TOKEN.
 *
 *   node --env-file=.env scripts/gmail-authorize.mjs
 *
 * Needs GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in .env: an OAuth client of
 * type "Desktop app" in the Workspace's Google Cloud project (consent screen
 * Internal, Gmail API enabled). Sign in as the inbox account (INBOX_ADDRESS)
 * when the browser asks, not your own.
 *
 * The token is printed here only: put it in .env and in Netlify (secret),
 * never in a tracked file. Run again if it's ever revoked (the dashboard then
 * says the inbox can't be reached and the function log says invalid_grant).
 */
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { exec } from 'node:child_process';

const { GMAIL_CLIENT_ID: clientId, GMAIL_CLIENT_SECRET: clientSecret, INBOX_ADDRESS: inbox } = process.env;
if (!clientId || !clientSecret) {
  console.error('Set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in .env first, then run with: node --env-file=.env scripts/gmail-authorize.mjs');
  process.exit(1);
}

const SCOPE = 'https://www.googleapis.com/auth/gmail.modify';
const state = randomBytes(16).toString('hex');

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname !== '/callback') return res.writeHead(404).end();
  const done = (msg) => { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(msg); server.close(); };

  if (url.searchParams.get('state') !== state) return done('State mismatch: start again.');
  if (url.searchParams.get('error')) {
    console.error('Google said:', url.searchParams.get('error'));
    return done('Not authorized. You can close this tab.');
  }
  const { port } = server.address();
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: url.searchParams.get('code') ?? '',
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: `http://127.0.0.1:${port}/callback`,
      grant_type: 'authorization_code',
    }),
  });
  const tokens = await tokenRes.json();
  if (!tokens.refresh_token) {
    console.error('No refresh token came back:', tokens.error ?? tokens);
    return done('Something went wrong; see the terminal.');
  }

  // Confirm which mailbox it is, so a token for the wrong account isn't saved by mistake
  const profile = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  }).then((r) => r.json());
  console.log(`\nConnected to: ${profile.emailAddress} (${profile.messagesTotal} messages)`);
  if (inbox && profile.emailAddress?.toLowerCase() !== inbox.toLowerCase()) {
    console.warn(`\n⚠  That is not INBOX_ADDRESS (${inbox}). Run again and sign in as ${inbox}.`);
  }
  console.log('\nAdd this to .env and to Netlify (mark it secret):\n');
  console.log(`GMAIL_REFRESH_TOKEN=${tokens.refresh_token}\n`);
  done(`Connected to ${profile.emailAddress}. You can close this tab and go back to the terminal.`);
});

server.listen(0, '127.0.0.1', () => {
  const { port } = server.address();
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `http://127.0.0.1:${port}/callback`,
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    state,
    ...(inbox ? { login_hint: inbox } : {}),
  }).toString();
  console.log(`Opening Google sign-in. Sign in as ${inbox || 'the inbox account'}.\nIf no browser opens, visit:\n\n${auth}\n`);
  exec(`${process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start ""' : 'xdg-open'} "${auth}"`);
});
