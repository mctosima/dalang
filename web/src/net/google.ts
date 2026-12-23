import { api, ApiError } from './api';
import type { User } from './types';

// Sign-in is one trip to Google's own page and back to /masuk with a signed ID token in the address.
// No script from Google runs on this site. The state proves that the trip began in this tab, and the
// server compares the nonce inside the signed token.

const KEY = 'dalang-masuk';
const back = () => `${location.origin}/masuk`;

export function toGoogle(clientId: string) {
  const trip = { state: crypto.randomUUID(), nonce: crypto.randomUUID(), path: location.pathname };
  sessionStorage.setItem(KEY, JSON.stringify(trip));
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: clientId, redirect_uri: back(), response_type: 'id_token', scope: 'openid profile',
    nonce: trip.nonce, state: trip.state, prompt: 'select_account', hl: 'id',
  }));
}

let arrival: Promise<User | null> | undefined;

/** Finishes a trip to Google if this page load is the way back. Leaves the address clean. */
export function fromGoogle(): Promise<User | null> {
  return (arrival ??= finish());
}

async function finish(): Promise<User | null> {
  if (location.pathname !== '/masuk') return null;
  const answer = new URLSearchParams(location.hash.slice(1));
  const trip = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { state: string; nonce: string; path: string } | null;
  sessionStorage.removeItem(KEY);
  history.replaceState(null, '', trip?.path ?? '/');
  dispatchEvent(new PopStateEvent('popstate'));
  if (answer.get('error') === 'access_denied') return null; // changed their mind
  const credential = answer.get('id_token');
  if (!credential && !answer.has('error') && !trip) return null; // opened /masuk by hand
  if (!credential || !trip || answer.get('state') !== trip.state) throw new ApiError('Login Google belum selesai, silakan ulangi.', 401);
  return api<User>('POST', '/api/auth/google', { credential, nonce: trip.nonce });
}
