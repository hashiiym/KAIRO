import { extractBearerToken, getServiceSupabase } from './echo/_shared.js';

const bucketHits = new Map();

function getUtcDayKey(nowMs = Date.now()) {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/**
 * Verifies the caller's Supabase session strictly from the Authorization Bearer JWT.
 * Never trusts client-supplied user_id fields, emails, or cookies.
 */
export async function verifyAuthenticatedRequest(req, deps = {}) {
  const adminClient = deps.adminClient !== undefined ? deps.adminClient : getServiceSupabase();

  if (typeof deps.resolveUserFn === 'function') {
    try {
      const user = await deps.resolveUserFn(req);
      if (user?.id) return { ok: true, user, adminClient };
    } catch {
      return {
        ok: false,
        status: 401,
        error: 'Your session is invalid or expired. Please sign in again.',
        adminClient,
      };
    }
    return {
      ok: false,
      status: 401,
      error: 'Authentication required. Sign in before accessing KAIRO AI or cloud sync.',
      adminClient,
    };
  }

  const token = extractBearerToken(req);
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: 'Authentication required. Sign in before using KAIRO APIs.',
      adminClient,
    };
  }

  if (!adminClient) {
    return {
      ok: false,
      status: 503,
      error: 'Server authentication service is not configured.',
      adminClient: null,
    };
  }

  try {
    const { data, error } = await adminClient.auth.getUser(token);
    if (error || !data?.user?.id) {
      return {
        ok: false,
        status: 401,
        error: 'Session expired or invalid. Sign in again to continue.',
        adminClient,
      };
    }
    return { ok: true, user: data.user, adminClient };
  } catch {
    return {
      ok: false,
      status: 401,
      error: 'Unable to verify your sign-in session. Please sign in again.',
      adminClient,
    };
  }
}

/**
 * Enforces sliding-window RPM (60s) and UTC daily quota per authenticated user & bucket.
 * Isolates counters cleanly per bucket+userId and supports resetting in tests via bucketHits.
 */
export function enforceUserRateAndQuota({
  userId,
  bucket = 'default',
  rpmLimit = 15,
  dailyLimit = 120,
  nowMs = Date.now(),
  store = bucketHits,
} = {}) {
  const uid = String(userId || '').trim();
  if (!uid) {
    return { allowed: false, status: 401, error: 'Authentication required.', retryAfterSec: 0 };
  }

  const key = `${bucket}:${uid}`;
  const today = getUtcDayKey(nowMs);
  const existing = store.get(key) || { hits: [], day: today, dayCount: 0 };

  const recentHits = existing.hits.filter((ts) => nowMs - ts < 60_000);
  const dayCount = existing.day === today ? existing.dayCount : 0;

  if (recentHits.length >= rpmLimit) {
    const oldest = recentHits[0] || nowMs;
    const retryAfterSec = Math.max(1, Math.ceil((60_000 - (nowMs - oldest)) / 1000));
    store.set(key, { hits: recentHits, day: today, dayCount });
    return {
      allowed: false,
      status: 429,
      retryAfterSec,
      error: `Rate limit exceeded (${rpmLimit} requests/minute per account). Retry in ${retryAfterSec}s.`,
    };
  }

  if (dayCount >= dailyLimit) {
    store.set(key, { hits: recentHits, day: today, dayCount });
    return {
      allowed: false,
      status: 429,
      retryAfterSec: 3600,
      error: `Daily quota exceeded (${dailyLimit} requests/day for ${bucket}).`,
    };
  }

  recentHits.push(nowMs);
  store.set(key, { hits: recentHits, day: today, dayCount: dayCount + 1 });
  return {
    allowed: true,
    remainingMinute: Math.max(0, rpmLimit - recentHits.length),
    remainingDay: Math.max(0, dailyLimit - (dayCount + 1)),
  };
}

export function resetRateLimitStoreForTests() {
  bucketHits.clear();
}
