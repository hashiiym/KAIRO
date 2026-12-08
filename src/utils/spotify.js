// Official Spotify Web API + OAuth 2.0 PKCE client utilities (no client secret, no audio mixing)

export const SPOTIFY_SCOPES = [
  'user-read-playback-state',
  'user-read-currently-playing',
  'user-modify-playback-state',
];

export const SPOTIFY_OPEN_URL = 'https://open.spotify.com';
const SPOTIFY_AUTH_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';

const SESSION_STORAGE_KEY = 'kairo_spotify_session_v1';
const PKCE_STORAGE_KEY = 'kairo_spotify_pkce_v1';

export class SpotifyApiError extends Error {
  constructor(message, { status = 0, code = 'SPOTIFY_ERROR', retryAfterSec = 0 } = {}) {
    super(message);
    this.name = 'SpotifyApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

export function isSpotifyPolicyConfirmed() {
  return (
    typeof import.meta !== 'undefined' &&
    import.meta.env?.VITE_SPOTIFY_POLICY_CONFIRMED === 'true'
  );
}

export function getSpotifyClientId() {
  return (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SPOTIFY_CLIENT_ID) || '';
}

export function getSpotifyRedirectUri() {
  const configured =
    typeof import.meta !== 'undefined' ? import.meta.env?.VITE_SPOTIFY_REDIRECT_URI : '';
  if (configured && String(configured).trim()) return String(configured).trim();
  if (typeof window !== 'undefined') return `${window.location.origin}/spotify-callback`;
  return '';
}

export function isSpotifyConfigured() {
  return Boolean(getSpotifyClientId().trim() && getSpotifyRedirectUri().trim());
}

function base64UrlEncode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generatePkceVerifier(length = 64) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const random = new Uint8Array(length);
  crypto.getRandomValues(random);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[random[i] % chars.length];
  }
  return out;
}

export function generateAuthState() {
  const random = new Uint8Array(24);
  crypto.getRandomValues(random);
  return base64UrlEncode(random);
}

export async function generatePkceChallenge(verifier) {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(digest));
}

export function readSpotifySession() {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.accessToken !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeSpotifySession(session) {
  if (typeof localStorage === 'undefined') return;
  try {
    if (!session) {
      localStorage.removeItem(SESSION_STORAGE_KEY);
      return;
    }
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {}
}

export function disconnectSpotify() {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {}
  }
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem(PKCE_STORAGE_KEY);
    } catch {}
  }
}

export function ensureSpotifySessionOwner(currentOwnerId = 'anon') {
  const normalizedOwner = currentOwnerId || 'anon';
  const session = readSpotifySession();
  if (session && session.ownerId && session.ownerId !== normalizedOwner) {
    disconnectSpotify();
    return null;
  }
  return session;
}

export async function startSpotifyLogin(ownerId = 'anon') {
  if (!isSpotifyPolicyConfirmed()) {
    throw new SpotifyApiError(
      'Spotify live controls are disabled until policy compatibility is confirmed.',
      { code: 'POLICY_LOCKED' }
    );
  }
  const clientId = getSpotifyClientId().trim();
  const redirectUri = getSpotifyRedirectUri().trim();
  if (!clientId || !redirectUri) {
    throw new SpotifyApiError(
      'Missing VITE_SPOTIFY_CLIENT_ID or VITE_SPOTIFY_REDIRECT_URI configuration.',
      { code: 'NOT_CONFIGURED' }
    );
  }

  const verifier = generatePkceVerifier(64);
  const challenge = await generatePkceChallenge(verifier);
  const state = generateAuthState();

  sessionStorage.setItem(
    PKCE_STORAGE_KEY,
    JSON.stringify({
      verifier,
      state,
      ownerId: ownerId || 'anon',
      createdAt: Date.now(),
    })
  );

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: SPOTIFY_SCOPES.join(' '),
    redirect_uri: redirectUri,
    state,
    code_challenge_method: 'S256',
    code_challenge: challenge,
  });

  window.location.assign(`${SPOTIFY_AUTH_URL}?${params.toString()}`);
}

let callbackInFlight = null;
const exchangedAuthCodes = new Set();

export async function handleSpotifyCallbackInUrl(currentOwnerId = 'anon') {
  if (typeof window === 'undefined') return { handled: false };
  if (callbackInFlight) return callbackInFlight;

  const url = new URL(window.location.href);
  const code = url.searchParams.get('code');
  const errorParam = url.searchParams.get('error');
  const state = url.searchParams.get('state');
  const isCallbackPath = url.pathname.replace(/\/+$/, '') === '/spotify-callback';

  const cleanUrl = () => {
    const clean = new URL(url.href);
    clean.searchParams.delete('code');
    clean.searchParams.delete('state');
    clean.searchParams.delete('error');
    clean.searchParams.delete('error_description');
    const targetPath = isCallbackPath ? '/' : clean.pathname || '/';
    const nextUrl = `${targetPath}${clean.search}${clean.hash}`;
    window.history.replaceState({}, '', nextUrl || '/');
  };

  let pkceRaw = null;
  try {
    pkceRaw = sessionStorage.getItem(PKCE_STORAGE_KEY);
  } catch {}

  if (!code && !errorParam) {
    if (isCallbackPath) cleanUrl();
    return { handled: false };
  }
  if (!isCallbackPath && !pkceRaw) {
    return { handled: false };
  }

  // Strip OAuth query parameters immediately so reloads or strict-mode remounts cannot replay them
  cleanUrl();

  let stored = null;
  try {
    stored = pkceRaw ? JSON.parse(pkceRaw) : null;
  } catch {}
  try {
    sessionStorage.removeItem(PKCE_STORAGE_KEY);
  } catch {}

  if (errorParam) {
    return {
      handled: true,
      error: `Spotify authorization denied: ${errorParam}`,
    };
  }

  if (!stored?.verifier || !stored?.state || stored.state !== state) {
    return {
      handled: true,
      error: 'Spotify authorization state mismatch. Please retry connecting.',
    };
  }

  if (stored.ownerId !== (currentOwnerId || 'anon')) {
    return {
      handled: true,
      error: 'Spotify login session changed before callback completed. Please reconnect.',
    };
  }

  if (!isSpotifyPolicyConfirmed()) {
    return {
      handled: true,
      error: 'Spotify live API controls are disabled until policy compatibility is confirmed.',
    };
  }

  if (exchangedAuthCodes.has(code)) {
    return { handled: false };
  }
  exchangedAuthCodes.add(code);

  callbackInFlight = (async () => {
    try {
      const body = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: getSpotifyRedirectUri(),
        client_id: getSpotifyClientId(),
        code_verifier: stored.verifier,
      });

      const res = await fetch(SPOTIFY_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload.access_token) {
        return {
          handled: true,
          error: payload.error_description || payload.error || 'Spotify token exchange failed.',
        };
      }

      const session = {
        accessToken: payload.access_token,
        refreshToken: payload.refresh_token || null,
        expiresAt: Date.now() + Math.max(60, Number(payload.expires_in) || 3600) * 1000,
        scope: payload.scope || SPOTIFY_SCOPES.join(' '),
        ownerId: currentOwnerId || 'anon',
      };
      writeSpotifySession(session);
      return { handled: true, session };
    } catch (err) {
      return {
        handled: true,
        error: err?.message || 'Network error exchanging Spotify authorization code.',
      };
    } finally {
      callbackInFlight = null;
    }
  })();

  return callbackInFlight;
}

let refreshInFlight = null;

export async function refreshSpotifyToken(currentOwnerId = 'anon') {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const existing = ensureSpotifySessionOwner(currentOwnerId);
    if (!existing?.refreshToken) {
      disconnectSpotify();
      throw new SpotifyApiError('Spotify session expired. Please reconnect Spotify.', {
        status: 401,
        code: 'REFRESH_FAILED',
      });
    }

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: existing.refreshToken,
      client_id: getSpotifyClientId(),
    });

    const res = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const payload = await res.json().catch(() => ({}));

    if (!res.ok || !payload.access_token) {
      disconnectSpotify();
      throw new SpotifyApiError(
        payload.error_description || 'Spotify session refresh failed. Please reconnect.',
        { status: res.status, code: 'REFRESH_FAILED' }
      );
    }

    const rotated = {
      accessToken: payload.access_token,
      refreshToken: payload.refresh_token || existing.refreshToken,
      expiresAt: Date.now() + Math.max(60, Number(payload.expires_in) || 3600) * 1000,
      scope: payload.scope || existing.scope,
      ownerId: existing.ownerId || currentOwnerId || 'anon',
    };
    writeSpotifySession(rotated);
    return rotated;
  })();

  try {
    return await refreshInFlight;
  } finally {
    refreshInFlight = null;
  }
}

async function getValidAccessToken(currentOwnerId = 'anon') {
  const session = ensureSpotifySessionOwner(currentOwnerId);
  if (!session) {
    throw new SpotifyApiError('Not connected to Spotify.', {
      status: 401,
      code: 'UNAUTHENTICATED',
    });
  }
  if (Date.now() >= (session.expiresAt || 0) - 60_000) {
    const refreshed = await refreshSpotifyToken(currentOwnerId);
    return refreshed.accessToken;
  }
  return session.accessToken;
}

export async function spotifyApiRequest(
  path,
  { method = 'GET', body = null, ownerId = 'anon', retryOn401 = true } = {}
) {
  if (!isSpotifyPolicyConfirmed()) {
    throw new SpotifyApiError(
      'Spotify live controls are disabled until policy compatibility is confirmed.',
      { code: 'POLICY_LOCKED' }
    );
  }

  let token = await getValidAccessToken(ownerId);
  let res;
  try {
    res = await fetch(`${SPOTIFY_API_BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== null ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== null ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new SpotifyApiError('Network error communicating with Spotify.', {
      code: 'NETWORK_ERROR',
    });
  }

  if (res.status === 401 && retryOn401) {
    const refreshed = await refreshSpotifyToken(ownerId);
    token = refreshed.accessToken;
    return spotifyApiRequest(path, { method, body, ownerId, retryOn401: false });
  }

  if (res.status === 204) {
    return null;
  }

  if (res.status === 429) {
    const retrySec = Math.max(2, Number.parseInt(res.headers.get('Retry-After') || '5', 10) || 5);
    throw new SpotifyApiError(`Spotify rate limit reached. Retrying in ${retrySec}s.`, {
      status: 429,
      code: 'RATE_LIMITED',
      retryAfterSec: retrySec,
    });
  }

  const payload = await res.json().catch(() => null);

  if (!res.ok) {
    const reason = payload?.error?.reason || '';
    const rawMsg = payload?.error?.message || `Spotify API error (${res.status})`;

    if (res.status === 403) {
      if (reason === 'PREMIUM_REQUIRED' || /premium/i.test(rawMsg)) {
        throw new SpotifyApiError('Spotify Premium is required for remote playback controls.', {
          status: 403,
          code: 'PREMIUM_REQUIRED',
        });
      }
      if (reason === 'RESTRICTION_VIOLATED' || /restrict/i.test(rawMsg)) {
        throw new SpotifyApiError('Playback command restricted by current Spotify device or state.', {
          status: 403,
          code: 'RESTRICTED',
        });
      }
      throw new SpotifyApiError(rawMsg, { status: 403, code: 'FORBIDDEN' });
    }

    if (res.status === 404) {
      throw new SpotifyApiError('Open Spotify and start playing a song.', {
        status: 404,
        code: 'NO_ACTIVE_DEVICE',
      });
    }

    throw new SpotifyApiError(rawMsg, { status: res.status, code: 'API_ERROR' });
  }

  return payload;
}

export function normalizePlaybackState(raw) {
  if (!raw || !raw.device) {
    return {
      active: false,
      noActiveDevice: true,
      isPlaying: false,
      trackName: '',
      artistName: '',
      albumName: '',
      albumArtUrl: '',
      trackUrl: SPOTIFY_OPEN_URL,
      progressMs: 0,
      durationMs: 0,
      device: null,
      disallows: {
        pausing: false,
        resuming: false,
        skipping_prev: true,
        skipping_next: true,
        seeking: true,
      },
      fetchedAt: Date.now(),
    };
  }

  const item = raw.item || null;
  const images = Array.isArray(item?.album?.images) ? item.album.images : [];
  const art = images[1]?.url || images[0]?.url || images[images.length - 1]?.url || '';
  const artists = Array.isArray(item?.artists)
    ? item.artists.map((a) => a?.name).filter(Boolean).join(', ')
    : item?.show?.publisher || '';
  const disallows = raw.actions?.disallows || {};

  return {
    active: true,
    noActiveDevice: false,
    isPlaying: Boolean(raw.is_playing),
    trackName: item?.name || '',
    artistName: artists,
    albumName: item?.album?.name || item?.show?.name || '',
    albumArtUrl: art,
    trackUrl: item?.external_urls?.spotify || SPOTIFY_OPEN_URL,
    progressMs: Math.max(0, Number(raw.progress_ms) || 0),
    durationMs: Math.max(0, Number(item?.duration_ms) || 0),
    device: {
      id: raw.device.id || null,
      name: raw.device.name || 'Spotify Device',
      type: raw.device.type || 'Speaker',
      volumePercent:
        typeof raw.device.volume_percent === 'number' ? raw.device.volume_percent : null,
      supportsVolume: raw.device.supports_volume !== false,
      isRestricted: Boolean(raw.device.is_restricted),
    },
    disallows: {
      pausing: Boolean(disallows.pausing),
      resuming: Boolean(disallows.resuming),
      skipping_prev: Boolean(disallows.skipping_prev),
      skipping_next: Boolean(disallows.skipping_next),
      seeking: Boolean(disallows.seeking),
    },
    fetchedAt: Date.now(),
  };
}

export async function getSpotifyPlaybackState(ownerId) {
  const data = await spotifyApiRequest('/me/player', { ownerId });
  return normalizePlaybackState(data);
}

export async function getSpotifyDevices(ownerId) {
  const data = await spotifyApiRequest('/me/player/devices', { ownerId });
  return Array.isArray(data?.devices) ? data.devices : [];
}

export async function playSpotify(ownerId, deviceId) {
  const query = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  return spotifyApiRequest(`/me/player/play${query}`, { method: 'PUT', ownerId });
}

export async function pauseSpotify(ownerId, deviceId) {
  const query = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  return spotifyApiRequest(`/me/player/pause${query}`, { method: 'PUT', ownerId });
}

export async function nextSpotifyTrack(ownerId, deviceId) {
  const query = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  return spotifyApiRequest(`/me/player/next${query}`, { method: 'POST', ownerId });
}

export async function prevSpotifyTrack(ownerId, deviceId) {
  const query = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  return spotifyApiRequest(`/me/player/previous${query}`, { method: 'POST', ownerId });
}

export async function setSpotifyVolume(ownerId, volumePercent, deviceId) {
  const clamped = Math.max(0, Math.min(100, Math.round(Number(volumePercent) || 0)));
  const params = new URLSearchParams({ volume_percent: String(clamped) });
  if (deviceId) params.set('device_id', deviceId);
  return spotifyApiRequest(`/me/player/volume?${params.toString()}`, { method: 'PUT', ownerId });
}

export async function seekSpotifyPlayback(ownerId, positionMs, deviceId) {
  const clamped = Math.max(0, Math.round(Number(positionMs) || 0));
  const params = new URLSearchParams({ position_ms: String(clamped) });
  if (deviceId) params.set('device_id', deviceId);
  return spotifyApiRequest(`/me/player/seek?${params.toString()}`, { method: 'PUT', ownerId });
}
