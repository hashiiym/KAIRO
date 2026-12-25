import { KAI_MOVEMENT_PERSONALITIES } from './kaiPreferences.js';

/**
 * Calm local behavior scheduler, gesture timings, directional eye vector math,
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
  glanceHoldMs: 800,
  settleMs: 380,
  tapBounceMs: 450,
  playfulWiggleMs: 1500,
  minorCelebrateMs: 1750,
  majorCelebrateMs: 2450,
  encouragingMs: 1900,
  finPulseMs: 1900,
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
  const tx =
    targetX !== undefined && targetX !== null && Number.isFinite(Number(targetX))
      ? Number(targetX)
      : cx;
  const ty =
    targetY !== undefined && targetY !== null && Number.isFinite(Number(targetY))
      ? Number(targetY)
      : cy;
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
  return Math.max(-8, Math.min(8, Number((d * 0.32).toFixed(1))));
}

function randomBetween([minMs, maxMs], rng = Math.random) {
  const r = typeof rng === 'function' ? rng() : Math.random();
  return Math.round(minMs + r * Math.max(0, maxMs - minMs));
}

export function getAutonomousMoodConfig(personalityId = 'balanced') {
  return (
    KAI_MOVEMENT_PERSONALITIES[personalityId] || KAI_MOVEMENT_PERSONALITIES.balanced
  );
}

/**
 * Picks a calm autonomous mood without ever emitting error, thinking, listening, or sleep.
 */
export function pickNextAutonomousMood({
  personalityId = 'balanced',
  lastMood = 'idle',
  rng = Math.random,
} = {}) {
  const pool =
    personalityId === 'relaxed'
      ? [
          { mood: 'relaxed', weight: 60, durationMs: 3600 },
          { mood: 'curious', weight: 25, durationMs: 2200 },
          { mood: 'happy', weight: 15, durationMs: 2000 },
        ]
      : personalityId === 'playful'
        ? [
            { mood: 'curious', weight: 35, durationMs: 2400 },
            { mood: 'playful', weight: 35, durationMs: 2000 },
            { mood: 'happy', weight: 30, durationMs: 2200 },
          ]
        : [
            { mood: 'curious', weight: 45, durationMs: 2200 },
            { mood: 'relaxed', weight: 30, durationMs: 3200 },
            { mood: 'happy', weight: 15, durationMs: 2000 },
            { mood: 'playful', weight: 10, durationMs: 1800 },
          ];

  const candidates = pool.filter((entry) => entry.mood !== lastMood);
  const activePool = candidates.length > 0 ? candidates : pool;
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
 * Single unified calm scheduler / state machine replacing competing timers.
 * Evaluates eligible windows for:
 *  - Sleep after inactivity (~3 min)
 *  - Autonomous roaming (Balanced 90-180s, Relaxed 3-5m, Playful 45-90s)
 *  - Playful expression (Balanced 2-4m)
 *  - Subtle body/fin movement (Balanced 30-60s)
 *  - Curious glance (Balanced 20-45s)
 */
export function createKaiBehaviorScheduler({
  personalityId = 'balanced',
  now = Date.now(),
  rng = Math.random,
} = {}) {
  let activePersonality = personalityId;
  let cfg = getAutonomousMoodConfig(activePersonality);

  const state = {
    lastActionAt: now,
    lastBehaviorKind: null,
    nextGlanceAt: now + randomBetween(cfg.glanceRangeMs, rng),
    nextMinorMoveAt: now + randomBetween(cfg.minorMoveRangeMs, rng),
    nextPlayfulAt: now + randomBetween(cfg.playfulRangeMs, rng),
    nextRoamAt: now + randomBetween(cfg.roamRangeMs, rng),
  };

  function setPersonality(nextId, currentTime = Date.now()) {
    if (nextId === activePersonality) return;
    activePersonality = nextId;
    cfg = getAutonomousMoodConfig(activePersonality);
    state.nextGlanceAt = currentTime + randomBetween(cfg.glanceRangeMs, rng);
    state.nextMinorMoveAt = currentTime + randomBetween(cfg.minorMoveRangeMs, rng);
    state.nextPlayfulAt = currentTime + randomBetween(cfg.playfulRangeMs, rng);
    state.nextRoamAt = currentTime + randomBetween(cfg.roamRangeMs, rng);
  }

  function step({
    now: currentTime = Date.now(),
    lastActivityAt = currentTime,
    canRoam = true,
    canEmote = true,
    isBusyOrFocused = false,
  } = {}) {
    if (isBusyOrFocused) {
      return { kind: null };
    }

    // Check extended inactivity sleep (~3 minutes default)
    if (canEmote && currentTime - lastActivityAt >= cfg.restTimeoutMs) {
      return { kind: 'sleep' };
    }

    // Cooldown guard prevents back-to-back overlapping actions
    if (currentTime - state.lastActionAt < cfg.minActionGapMs) {
      return { kind: null };
    }

    // Prioritize roaming if due (stays stationary until its next 90-180s window)
    if (canRoam && currentTime >= state.nextRoamAt) {
      state.lastActionAt = currentTime;
      state.lastBehaviorKind = 'roam';
      state.nextRoamAt = currentTime + randomBetween(cfg.roamRangeMs, rng);
      return { kind: 'roam' };
    }

    if (!canEmote) return { kind: null };

    // Collect due calm expressions/micro-motions avoiding repeating the exact same action
    const due = [];
    if (currentTime >= state.nextPlayfulAt) due.push('playful');
    if (currentTime >= state.nextMinorMoveAt) due.push('minor_move');
    if (currentTime >= state.nextGlanceAt) due.push('glance');

    if (due.length === 0) return { kind: null };

    const nonRepeat = due.find((k) => k !== state.lastBehaviorKind) || due[0];
    state.lastActionAt = currentTime;
    state.lastBehaviorKind = nonRepeat;

    if (nonRepeat === 'playful') {
      state.nextPlayfulAt = currentTime + randomBetween(cfg.playfulRangeMs, rng);
      return { kind: 'playful', mood: 'playful', durationMs: 1850 };
    }
    if (nonRepeat === 'minor_move') {
      state.nextMinorMoveAt = currentTime + randomBetween(cfg.minorMoveRangeMs, rng);
      return {
        kind: 'minor_move',
        mood: activePersonality === 'relaxed' ? 'relaxed' : 'idle',
        durationMs: KAI_GESTURE_TIMINGS.finPulseMs,
      };
    }

    state.nextGlanceAt = currentTime + randomBetween(cfg.glanceRangeMs, rng);
    return { kind: 'glance', mood: 'curious', durationMs: 1900 };
  }

  return {
    setPersonality,
    step,
    getSnapshot: () => ({ ...state, personalityId: activePersonality }),
  };
}

/**
 * Resolves KAI's effective rendered expression following exact 6-tier priority:
 *  1. Direct user interaction (tap reaction, drag, hover)
 *  2. Recording, processing, responding, or AI error
 *  3. Confirmed achievement / encouraging feedback
 *  4. Focus (Pomodoro/Focus) and Resting/Sleeping (~3m inactivity)
 *  5. Autonomous behavior (curious glance, subtle playful/relaxed)
 *  6. Default calm idle
 */
export function resolveEffectiveKaiExpression({
  interactionReaction = null, // explicit user tap/double-tap reaction
  isDragging = false,
  isHovered = false,
  chatKaiState = 'idle',
  achievementReaction = null, // { type: 'celebrate' | 'encouraging', major?: boolean }
  isFocusMode = false,
  isPomodoroRunning = false,
  isCompactOpen = false,
  isChatOpen = false,
  isResting = false,
  autonomousMood = 'idle',
} = {}) {
  // Tier 1: Active direct user interaction (tap bounce / double-tap / dragging)
  if (interactionReaction?.type) {
    return interactionReaction.type;
  }
  if (isDragging) {
    return 'curious';
  }

  // Tier 2: Recording, processing, responding & AI error
  const liveChat = String(chatKaiState || 'idle').toLowerCase();
  if (KAI_MOOD_PRIORITY_BUSY.has(liveChat)) {
    return liveChat;
  }

  // Tier 3: Confirmed achievement celebration / warm quiz encouragement
  if (achievementReaction?.type) {
    return achievementReaction.type;
  }
  if (liveChat === 'success') {
    return 'celebrate';
  }

  // Tier 4: Focus and resting states (active chat keeps KAI calmly attentive)
  if (isFocusMode || isPomodoroRunning) {
    return 'focus';
  }
  if (isCompactOpen || isChatOpen) {
    return 'happy';
  }
  if (isResting) {
    return 'sleeping';
  }

  // Tier 5: Passive pointer hover & calm autonomous mood
  if (isHovered) {
    return 'curious';
  }
  if (autonomousMood && autonomousMood !== 'idle') {
    return autonomousMood;
  }

  // Tier 6: Default calm idle
  return 'idle';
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
  type = 'celebrate',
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
