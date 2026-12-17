import { requireUser } from '../lib/auth';
import { pipeline, pipelineConfigured } from '../lib/pipeline';

/**
 * The date of the next maintenance day on the agency calendar, for the
 * "From Eric" card, read through the Pipeline's client-web-team with this
 * client's dashboard key (so no database credential lives here). Only the date
 * is passed on; the card's notes are in src/config/maintenance-notes.ts.
 *
 * Env: PIPELINE_FUNCTIONS_URL, PIPELINE_DASHBOARD_KEY
 *
 * Unconfigured, it answers { configured: false } and the card shows no date.
 */

const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=300' };

export async function handler(event: { headers: Record<string, string> }) {
  const auth = await requireUser(event);
  if ('statusCode' in auth) return auth;

  if (!pipelineConfigured()) {
    return { statusCode: 200, headers: JSON_HEADERS, body: JSON.stringify({ configured: false }) };
  }

  try {
    const { nextVisit } = await pipeline<{ nextVisit: string | null }>('client-web-team');
    return { statusCode: 200, headers: JSON_HEADERS, body: JSON.stringify({ configured: true, nextVisit }) };
  } catch (err) {
    console.error('web-team failed:', err instanceof Error ? err.message : err);
    return { statusCode: 502, body: JSON.stringify({ error: 'The next maintenance day could not be loaded.' }) };
  }
}
