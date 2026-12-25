import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeDirectionalEyeOffset,
  computeDragBodyTiltDeg,
  createAchievementDeduplicator,
  createKaiBehaviorScheduler,
  emitKaiAchievement,
  getAutonomousMoodConfig,
  pickNextAutonomousMood,
  resolveEffectiveKaiExpression,
} from '../src/utils/kaiBehavior.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('resolveEffectiveKaiExpression enforces exact 6-tier priority order over autonomous moods', () => {
  // Tier 1: Direct user interaction (tap bounce / double-tap / drag / hover) > busy / focus / achievement
  assert.equal(
    resolveEffectiveKaiExpression({
      interactionReaction: { type: 'playful' },
      chatKaiState: 'thinking',
      isFocusMode: true,
      autonomousMood: 'relaxed',
    }),
    'playful'
  );
  assert.equal(
    resolveEffectiveKaiExpression({
      isDragging: true,
      isResting: true,
      autonomousMood: 'relaxed',
    }),
    'curious'
  );

  // Tier 2: Recording / processing / responding / AI error > achievements & focus
  assert.equal(
    resolveEffectiveKaiExpression({
      chatKaiState: 'recording',
      achievementReaction: { type: 'celebrate', major: true },
      isFocusMode: true,
      autonomousMood: 'playful',
    }),
    'recording'
  );
  assert.equal(
    resolveEffectiveKaiExpression({
      chatKaiState: 'thinking',
      isCompactOpen: true,
      autonomousMood: 'curious',
    }),
    'thinking'
  );
  assert.equal(
    resolveEffectiveKaiExpression({
      chatKaiState: 'error',
      autonomousMood: 'happy',
    }),
    'error'
  );

  // Tier 3: Confirmed achievement celebration > passive hover, focus & resting states
  assert.equal(
    resolveEffectiveKaiExpression({
      chatKaiState: 'idle',
      isHovered: true,
      achievementReaction: { type: 'celebrate', major: true },
      isFocusMode: true,
      isResting: true,
      autonomousMood: 'relaxed',
    }),
    'celebrate'
  );

  // Tier 4: Focus / Pomodoro / Sleeping states > autonomous mood
  assert.equal(
    resolveEffectiveKaiExpression({
      chatKaiState: 'idle',
      isFocusMode: true,
      autonomousMood: 'playful',
    }),
    'focus'
  );
  assert.equal(
    resolveEffectiveKaiExpression({
      chatKaiState: 'idle',
      isPomodoroRunning: true,
      autonomousMood: 'curious',
    }),
    'focus'
  );
  assert.equal(
    resolveEffectiveKaiExpression({
      chatKaiState: 'idle',
      isResting: true,
      autonomousMood: 'playful',
    }),
    'sleeping'
  );

  // Tier 5 & 6: Calm autonomous mood & default idle
  assert.equal(
    resolveEffectiveKaiExpression({
      chatKaiState: 'idle',
      autonomousMood: 'curious',
    }),
    'curious'
  );
  assert.equal(resolveEffectiveKaiExpression({ chatKaiState: 'idle' }), 'idle');
});

test('Autonomous scheduler calibrates calm Balanced (90-180s), Relaxed (3-5m), and Playful (45-90s) intervals cleanly', () => {
  const relaxed = getAutonomousMoodConfig('relaxed');
  const balanced = getAutonomousMoodConfig('balanced');
  const playful = getAutonomousMoodConfig('playful');

  assert.deepEqual(balanced.glanceRangeMs, [20_000, 45_000]);
  assert.deepEqual(balanced.minorMoveRangeMs, [30_000, 60_000]);
  assert.deepEqual(balanced.roamRangeMs, [90_000, 180_000]);
  assert.deepEqual(balanced.playfulRangeMs, [120_000, 240_000]);
  assert.equal(balanced.restTimeoutMs, 180_000);

  assert.deepEqual(relaxed.roamRangeMs, [180_000, 300_000]);
  assert.deepEqual(playful.roamRangeMs, [45_000, 90_000]);

  // Verify scheduler stays calm on boot (t=0 -> t=15s -> idle/no rapid jump), then emits glance/roam calmly
  const t0 = 1_000_000;
  const sched = createKaiBehaviorScheduler({ personalityId: 'balanced', now: t0, rng: () => 0.5 });

  // First 15s: strictly stationary & calm
  assert.deepEqual(sched.step({ now: t0 + 10_000, lastActivityAt: t0 }), { kind: null });

  // At ~33s (mid of 20-45s glance window): eligible glance fires
  const step1 = sched.step({ now: t0 + 34_000, lastActivityAt: t0 + 30_000 });
  assert.equal(step1.kind, 'glance');

  // Immediate next tick inside minActionGapMs (14s): cooldown blocks overlapping behavior
  assert.deepEqual(sched.step({ now: t0 + 38_000, lastActivityAt: t0 + 30_000 }), { kind: null });

  // At ~135s (mid of 90-180s Balanced roam window): eligible roam fires once
  const stepRoam = sched.step({ now: t0 + 140_000, lastActivityAt: t0 + 120_000 });
  assert.equal(stepRoam.kind, 'roam');

  // Busy or focused skips autonomous actions cleanly
  assert.deepEqual(
    sched.step({ now: t0 + 300_000, lastActivityAt: t0 + 290_000, isBusyOrFocused: true }),
    { kind: null }
  );

  // Extended inactivity >= 180s triggers calm sleeping rest
  const sleepStep = sched.step({ now: t0 + 220_000, lastActivityAt: t0 });
  assert.equal(sleepStep.kind, 'sleep');

  // Autonomous mood pool never emits negative/error/listening/thinking moods or back-to-back repeats
  let prev = 'idle';
  for (let i = 0; i < 12; i += 1) {
    const next = pickNextAutonomousMood({ personalityId: 'balanced', lastMood: prev });
    assert.equal(['error', 'thinking', 'listening', 'sleeping'].includes(next.mood), false);
    assert.notEqual(next.mood, prev);
    prev = next.mood;
  }
});

test('Directional eye vector and drag tilt stay cleanly bounded inside CRT limits', () => {
  const farLeftTop = computeDirectionalEyeOffset(0, 0, { x: 1100, y: 700 }, 74, 1);
  assert.ok(farLeftTop.x >= -3.8 && farLeftTop.x < 0);
  assert.ok(farLeftTop.y >= -2.8 && farLeftTop.y < 0);

  const farRightBottom = computeDirectionalEyeOffset(2400, 1800, { x: 24, y: 70 }, 104, 1.2);
  assert.ok(farRightBottom.x > 0 && farRightBottom.x <= 3.8);
  assert.ok(farRightBottom.y > 0 && farRightBottom.y <= 2.8);

  assert.equal(computeDragBodyTiltDeg(0), 0);
  assert.equal(computeDragBodyTiltDeg(100), 8);
  assert.equal(computeDragBodyTiltDeg(-100), -8);
});

test('Achievement deduplicator prevents hydration noise and duplicate rapid triggers', () => {
  const dedup = createAchievementDeduplicator({ windowMs: 10_000 });
  dedup.setHydrating(true);
  assert.equal(dedup.shouldAccept('task:1', 1000), false);
  dedup.setHydrating(false);

  assert.equal(dedup.shouldAccept('task:1', 2000), true);
  assert.equal(dedup.shouldAccept('task:1', 5000), false);
  assert.equal(dedup.shouldAccept('task:2', 5500), true);
  assert.equal(dedup.shouldAccept('task:1', 15_000), true);

  assert.equal(
    emitKaiAchievement({ type: 'celebrate', reason: 'unit_test', dedupKey: `unit:${Date.now()}` }),
    true
  );
});

test('KAI calm idle animations avoid continuous fin/antenna flapping and support reduced-motion', () => {
  const css = fs.readFileSync(
    path.join(ROOT_DIR, 'src', 'components', 'kai', 'kaiAnimations.css'),
    'utf8'
  );
  const beh = fs.readFileSync(path.join(ROOT_DIR, 'src', 'utils', 'kaiBehavior.js'), 'utf8');
  assert.equal(/\bfetch\s*\(|sarvam\.ai/i.test(beh), false);
  assert.ok(css.includes('prefers-reduced-motion: reduce'));
  // Periodic subtle pulses run once per trigger rather than infinite frantic loops
  assert.ok(css.includes('kaiFinFlapLeft 1.9s ease-in-out 1'));
  assert.ok(css.includes('kaiAntennaPulse 1.8s ease-in-out 1'));
  assert.ok(css.includes('translateY(-2.5px)'));
});
