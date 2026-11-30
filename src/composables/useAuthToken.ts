import { useAuth0 } from '@auth0/auth0-vue';

/**
 * The token the dashboard sends to its Netlify functions.
 *
 * We send the Auth0 **ID token**, a JWT signed by the tenant and audienced to
 * this SPA, which the functions verify against the tenant JWKS (see netlify/lib/auth.ts).
 * No Auth0 API (audience) is registered for this tenant, so the access token
 * itself is of no use to the functions.
 *
 * The ID token expires sooner than the cached access token (Auth0 defaults:
 * 10 hours vs 24), so a session left open overnight kept sending an expired ID
 * token and every function answered 401 ("exp" claim check failed). Now an ID
 * token close to expiry is renewed first: a forced silent refresh (refresh
 * token, see main.ts) returns a fresh one. If that fails, the session is over
 * and the user is sent to sign in again rather than shown 401 errors.
 */
const MARGIN_SECONDS = 60;

// One renewal at a time: the overview fires several calls at once
let renewing: Promise<string> | null = null;

export function useAuthToken() {
  const { idTokenClaims, getAccessTokenSilently, loginWithRedirect } = useAuth0();

  const fresh = () => {
    const claims = idTokenClaims.value;
    return Boolean(claims?.__raw && typeof claims.exp === 'number' && claims.exp - MARGIN_SECONDS > Date.now() / 1000);
  };

  return async function authToken(): Promise<string> {
    if (fresh()) return idTokenClaims.value!.__raw;
    renewing ??= renew().finally(() => { renewing = null; });
    return renewing;
  };

  async function renew(): Promise<string> {
    try {
      // cacheMode 'off' skips the still-valid cached access token and renews
      // both tokens; detailedResponse hands back the new ID token directly.
      const res = await getAccessTokenSilently({ cacheMode: 'off', detailedResponse: true });
      if (res?.id_token) return res.id_token;
    } catch (err) {
      console.warn('Session refresh failed; signing in again.', err);
    }

    await loginWithRedirect({ appState: { targetUrl: window.location.pathname + window.location.search } });
    throw new Error('Your session has expired. Please sign in again.');
  }
}
