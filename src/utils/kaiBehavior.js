/**
 * Pure local behavior engine, gesture timing constants, directional eye vector math,
 * and deduplicated achievement event bus for KAI-01.
 * Runs 100% client-side with zero Sarvam or external API calls.
 */

export const KAI_ACHIEVEMENT_EVENT = 'kairo:kai-achievement';

export const KAI_MOOD_PRIORITY_BUSY = new Set([
  'recording',
  'listening',
  'transcribing',
  'thinking',
  'responding',
  'speaking',
  'error',
]);

export const KAI_GESTURE_TIMINGS = {
  dragDistancePx: 6,
  longPressMs: 520,
  doubleTapMs: 240,
  glanceHoldMs: 750,
  settleMs: 360,
  tapBounceMs: 420,
  playfulWiggleMs: 1400,
  minorCelebrateMs: 1800,
  majorCelebrateMs: 2800,
  encouragingMs: 2000,
};

/**
 * Computes clamped CRT eye offset toward a screen point relative to KAI's center.
 */
export function computeDirectionalEyeOffset(
  targetX,
  targetY,
  kaiPos = { x: 0, y: 0 },
  widgetSize = 74,
  scale = 1
) {
  const cx = (Number.isFinite(Number(kaiPos?.x)) ? Number(kaiPos.x) : 0) + widgetSize / 2;
  const cy = (Number.isFinite(Number(kaiPos?.y)) ? Number(kaiPos.y) : 0) + widgetSize / 2;
  const tx = targetX !== undefined && targetX !== null && Number.isFinite(Number(targetX)) ? Number(targetX) : cx;
  const ty = targetY !== undefined && targetY !== null && Number.isFinite(Number(targetY)) ? Number(targetY) : cy;
  const dx = (tx - cx) / 140;
  const dy = (ty - cy) / 140;
  return {
    x: Math.max(-3.8, Math.min(3.8, Number((dx * 3.4 * scale).toFixed(2)))),
    y: Math.max(-2.8, Math.min(2.8, Number((dy * 2.5 * scale).toFixed(2)))),
  };
}

/**
 * Computes subtle horizontal drag tilt proportional to drag delta.
 */
export function computeDragBodyTiltDeg(deltaX = 0) {
  const d = Number(deltaX) || 0;
  if (Math.abs(d) < 2) return 0;
  return Math.max(-9, Math.min(9, Number((d * 0.35).toFixed(1))));
}

/**
 * Personality-calibrated spontaneous mood table & non-repetitive picker.
 */
const MOOD_POOLS = {
  relaxed: [
    { mood: 'relaxed', weight: 45, durationMs: 4500 },
    { mood: 'curious', weight: 25, durationMs: 2400 },
    { mood: 'happy', weight: 20, durationMs: 2200 },
    { mood: 'idle', weight: 10, durationMs: 3000 },
  ],
  balanced: [
    { mood: 'curious', weight: 35, durationMs: 2600 },
    { mood: 'happy', weight: 25, durationMs: 2400 },
    { mood: 'playful', weight: 20, durationMs: 2200 },
    { mood: 'relaxed', weight: 20, durationMs: 3200 },
  ],
  playful: [
    { mood: 'playful', weight: 40, durationMs: 2400 },
    { mood: 'curious', weight: 30, durationMs: 2400 },
    { mood: 'happy', weight: 25, durationMs: 2500 },
    { mood: 'relaxed', weight: 5, durationMs: 2200 },
  ],
};

export function getAutonomousMoodConfig(personalityId = 'balanced') {
  if (personalityId === 'relaxed') {
    return {
      minIntervalMs: 14_000,
      maxIntervalMs: 22_000,
      cooldownMs: 10_000,
      pool: MOOD_POOLS.relaxed,
    };
  }
  if (personalityId === 'playful') {
    return {
      minIntervalMs: 5_000,
      maxIntervalMs: 9_500,
      cooldownMs: 4_000,
      pool: MOOD_POOLS.playful,
    };
  }
  return {
    minIntervalMs: 8_500,
    maxIntervalMs: 14_500,
    cooldownMs: 6_500,
    pool: MOOD_POOLS.balanced,
  };
}

export function pickNextAutonomousMood({
  personalityId = 'balanced',
  lastMood = 'idle',
  rng = Math.random,
} = {}) {
  const cfg = getAutonomousMoodConfig(personalityId);
  const candidates = cfg.pool.filter((entry) => entry.mood !== lastMood);
  const activePool = candidates.length > 0 ? candidates : cfg.pool;
  const totalWeight = activePool.reduce((sum, item) => sum + item.weight, 0);
  let target = (typeof rng === 'function' ? rng() : Math.random()) * totalWeight;
  for (const item of activePool) {
    target -= item.weight;
    if (target <= 0) {
      return { mood: item.mood, durationMs: item.durationMs };
    }
  }
  return { mood: activePool[0].mood, durationMs: activePool[0].durationMs };
}

/**
 * Resolves KAI's effective rendered expression with strict priority:
 * Active chat/voice/AI work > Focus/Pomodoro > Explicit reaction/celebration
 * > Sleepy/Resting > Hover/Tap > Autonomous mood > Idle.
 */
export function resolveEffectiveKaiExpression({
  chatKaiState = 'idle',
  isFocusMode = false,
  isPomodoroRunning = false,
  activeReaction = null, // { type: 'celebrate' | 'encouraging' | 'playful' | 'happy', major?: boolean }
  isDragging = false,
  isHovered = false,
  isCompactOpen = false,
  isChatOpen = false,
  isResting = false,
  autonomousMood = 'idle',
} = {}) {
  const liveChat = String(chatKaiState || 'idle').toLowerCase();
  if (KAI_MOOD_PRIORITY_BUSY.has(liveChat)) {
    return liveChat;
  }
  if (activeReaction?.type) {
    return activeReaction.type;
  }
  if (liveChat === 'success') {
    return 'celebrate';
  }
  if (isFocusMode || isPomodoroRunning) {
    return 'focus';
  }
  if (isCompactOpen || isChatOpen) {
    return 'happy';
  }
  if (isDragging) {
    return 'curious';
  }
  if (isResting) {
    return 'sleeping';
  }
  if (isHovered) {
    return 'curious';
  }
  return autonomousMood || 'idle';
}

/**
 * Bounded deduplication tracker to ensure initial hydration, retries, or repeated
 * realtime emissions never trigger duplicate celebration animations.
 */
export function createAchievementDeduplicator({ windowMs = 60_000 } = {}) {
  const seen = new Map();
  let hydrating = false;

  return {
    setHydrating(val) {
      hydrating = Boolean(val);
    },
    isHydrating() {
      return hydrating;
    },
    shouldAccept(dedupKey, now = Date.now()) {
      if (hydrating) return false;
      const key = String(dedupKey || '').trim();
      if (!key) return true;

      // Prune stale entries cleanly
      for (const [k, ts] of seen.entries()) {
        if (now - ts > windowMs) seen.delete(k);
      }

      const prevTs = seen.get(key);
      if (prevTs && now - prevTs < windowMs) {
        return false;
      }
      seen.set(key, now);
      return true;
    },
    reset() {
      seen.clear();
      hydrating = false;
    },
  };
}

const sharedDeduplicator = createAchievementDeduplicator({ windowMs: 45_000 });

export function setKaiAchievementHydrating(isHydrating) {
  sharedDeduplicator.setHydrating(isHydrating);
}

/**
 * Emits a deduplicated local achievement or encouraging feedback event for KAI-01.
 * Safe in SSR/Node tests (no-op if window is undefined).
 */
export function emitKaiAchievement({
  type = 'celebrate', // 'celebrate' | 'encouraging'
  reason = 'milestone',
  dedupKey = '',
  major = false,
} = {}) {
  if (!sharedDeduplicator.shouldAccept(dedupKey)) {
    return false;
  }
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') {
    return true;
  }
  try {
    window.dispatchEvent(
      new CustomEvent(KAI_ACHIEVEMENT_EVENT, {
        detail: {
          type,
          reason,
          major: Boolean(major),
          timestamp: Date.now(),
        },
      })
    );
  } catch {}
  return true;
}

export function subscribeKaiAchievements(handler) {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {};
  }
  const wrapped = (evt) => {
    if (evt?.detail) handler?.(evt.detail);
  };
  window.addEventListener(KAI_ACHIEVEMENT_EVENT, wrapped);
  return () => window.removeEventListener(KAI_ACHIEVEMENT_EVENT, wrapped);
}
