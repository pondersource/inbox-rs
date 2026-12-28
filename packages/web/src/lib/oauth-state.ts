// Bind OAuth callbacks to a short-lived attempt in this browser tab.
const PENDING_KEY = 'inbox-rs:pending-oauth';
const MAX_AGE_MS = 15 * 60 * 1000;
const CALLBACK_KEYS = new Set([
  'error',
  'error_description',
  'error_uri',
  'access_token',
  'token_type',
  'expires_in',
  'scope',
  'code',
  'state',
  'rsDiscovery',
  'remotestorage',
]);

/** Backends whose own library reads and checks the login callback. The
 * remoteStorage OAuth handler ignores callbacks for these, so there is nothing
 * to guard, and removing `code` or `state` would break their login. */
const SELF_CHECKED_BACKENDS = new Set([
  'solid',
  'lws',
  'onedrive',
  'nextgraph',
  'atomic',
]);

function backendChecksCallback(): boolean {
  try {
    return SELF_CHECKED_BACKENDS.has(
      localStorage.getItem('remotestorage:backend') ?? '',
    );
  } catch {
    return false;
  }
}

/** remotestorage.js starts its PKCE flow without going through
 * `rs.authorize`, and keeps that flow's own per-tab state, which it checks
 * before exchanging the code. */
function isLibraryPkceCallback(params: URLSearchParams): boolean {
  // A token or discovery data never belongs to a code flow.
  if (
    ['access_token', 'rsDiscovery', 'remotestorage'].some((key) =>
      params.has(key),
    )
  ) {
    return false;
  }
  try {
    const state = sessionStorage.getItem('remotestorage:state');
    return (
      !!state &&
      !!sessionStorage.getItem('remotestorage:codeVerifier') &&
      params.get('state') === state
    );
  } catch {
    return false;
  }
}

/** LWS and OneDrive only become the stored backend once their login is
 * complete, so the callback of a first login arrives before that. Each keeps a
 * record of the login in progress, and checks the callback against it. */
function isPendingProviderCallback(url: URL): boolean {
  const read = (key: string) =>
    JSON.parse(sessionStorage.getItem(key) ?? 'null');
  try {
    const lws = read('remotestorage:lws:openid-pending');
    if (lws?.state && url.searchParams.get('state') === lws.state) return true;
    // OneDrive logs in through a popup, which loads this app.
    const popup = read('remotestorage:onedrive-popup');
    const age = Date.now() - popup?.created;
    return (
      !!window.opener &&
      popup?.url === url.origin + url.pathname &&
      age >= 0 &&
      age < 10 * 60 * 1000
    );
  } catch {
    return false;
  }
}

/** Set when this page load carries a trusted OAuth callback — i.e. the user
 * just authorized, as opposed to a page load that resumes a stored session. */
let freshAuthorization = false;

/** True once, for the first `connected` after a trusted callback. */
export function consumeFreshAuthorization(): boolean {
  const fresh = freshAuthorization;
  freshAuthorization = false;
  return fresh;
}

type PendingAuthorization = {
  state: string;
  returnState: string;
  createdAt: number;
};

/** Store a callback nonce before redirecting; unavailable storage fails closed. */
export function beginOAuthAuthorization(returnState: string): string {
  const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  const pending: PendingAuthorization = {
    state,
    returnState,
    createdAt: Date.now(),
  };
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  return state;
}

/**
 * Run before constructing remoteStorage, which otherwise trusts URL errors and
 * tokens without checking OAuth state. Preserve unrelated query/hash routing.
 * Valid callbacks are consumed once and get their original route state back.
 */
export function guardOAuthCallback(): void {
  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  const params = new URLSearchParams(url.search);
  for (const [key, value] of fragment) params.set(key, value);
  if (
    ![
      'error',
      'access_token',
      'code',
      'state',
      'rsDiscovery',
      'remotestorage',
    ].some((key) => params.has(key))
  )
    return;

  if (backendChecksCallback() || isPendingProviderCallback(url)) return;
  if (isLibraryPkceCallback(params)) {
    freshAuthorization = !params.has('error') && !!params.get('code');
    return;
  }

  let pending: PendingAuthorization | undefined;
  try {
    const saved = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? 'null');
    if (
      saved &&
      typeof saved.state === 'string' &&
      typeof saved.returnState === 'string' &&
      typeof saved.createdAt === 'number'
    ) {
      pending = saved;
    }
  } catch {
    // Missing/corrupt/unavailable session storage cannot authorize a callback.
  }
  const age = pending ? Date.now() - pending.createdAt : Infinity;
  const trusted =
    pending &&
    params.get('state') === pending.state &&
    age >= 0 &&
    age <= MAX_AGE_MS;

  if (trusted) {
    try {
      sessionStorage.removeItem(PENDING_KEY);
    } catch {
      // If the nonce cannot be consumed, reject the callback below.
      pending = undefined;
    }
  }
  if (trusted && pending) {
    // Only a granted authorization is fresh: a denial (error=, empty token)
    // must not confirm a session restored meanwhile.
    freshAuthorization =
      !params.has('error') &&
      (!!params.get('access_token') || !!params.get('code'));
    // remoteStorage uses state to restore the hash, so never pass our nonce
    // through as an application route. Its state parser also treats any
    // embedded rsDiscovery= text as storage configuration, so drop such routes.
    url.searchParams.delete('state');
    fragment.set(
      'state',
      pending.returnState.includes('rsDiscovery') ? '' : pending.returnState,
    );
    url.hash = fragment.toString();
  } else {
    for (const key of CALLBACK_KEYS) url.searchParams.delete(key);
    // Avoid serializing hash routes as URLSearchParams (which encodes '/?').
    url.hash = url.hash
      .slice(1)
      .split('&')
      .filter((part) => {
        const key = new URLSearchParams(part).keys().next().value;
        return !key || !CALLBACK_KEYS.has(key);
      })
      .join('&');
  }
  window.history.replaceState(window.history.state, '', url);
}
