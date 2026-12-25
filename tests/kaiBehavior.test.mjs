import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeDirectionalEyeOffset,
  computeDragBodyTiltDeg,
  createAchievementDeduplicator,
  emitKaiAchievement,
  getAutonomousMoodConfig,
  pickNextAutonomousMood,
  resolveEffectiveKaiExpression,
} from '../src/utils/kaiBehavior.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('resolveEffectiveKaiExpression enforces real application state priority over autonomous moods', () => {
  // Busy states override autonomous mood, focus, hover, and celebrations
  assert.equal(
    resolveEffectiveKaiExpression({
      chatKaiState: 'recording',
      isFocusMode: true,
      activeReaction: { type: 'celebrate' },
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

  // Achievement reaction overrides focus, resting, and autonomous moods
  assert.equal(
    resolveEffectiveKaiExpression({
      chatKaiState: 'idle',
      isFocusMode: true,
      isResting: true,
      activeReaction: { type: 'celebrate', major: true },
      autonomousMood: 'relaxed',
    }),
    'celebrate'
  );

  // Focus mode & Pomodoro prevent playful/curious autonomous drift
  assert.equal(
    resolveEffectiveKaiExpression({
      chatKaiState: 'idle',
      isFocusMode: true,
      isHovered: true,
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

  // Active chat stays attentive (happy), never sleepy or roaming
  assert.equal(
    resolveEffectiveKaiExpression({
      chatKaiState: 'idle',
      isCompactOpen: true,
      isResting: true,
      autonomousMood: 'sleeping',
    }),
    'happy'
  );

  // Resting overrides hover / autonomous mood when idle
  assert.equal(
    resolveEffectiveKaiExpression({
      chatKaiState: 'idle',
      isResting: true,
      autonomousMood: 'playful',
    }),
    'sleeping'
  );

  // Autonomous mood surfaces cleanly when calm and idle
  assert.equal(
    resolveEffectiveKaiExpression({
      chatKaiState: 'idle',
      autonomousMood: 'relaxed',
    }),
    'relaxed'
  );
});

test('Autonomous mood engine avoids consecutive repeats and scales cadence by personality', () => {
  const relaxed = getAutonomousMoodConfig('relaxed');
  const balanced = getAutonomousMoodConfig('balanced');
  const playful = getAutonomousMoodConfig('playful');

  assert.ok(relaxed.minIntervalMs > balanced.minIntervalMs);
  assert.ok(balanced.minIntervalMs > playful.minIntervalMs);

  let prev = 'idle';
  for (let i = 0; i < 15; i += 1) {
    const next = pickNextAutonomousMood({ personalityId: 'playful', lastMood: prev });
    assert.notEqual(next.mood, prev, 'Never repeat identical spontaneous mood twice in a row');
    assert.ok(next.durationMs > 0);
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
  assert.equal(computeDragBodyTiltDeg(100), 9);
  assert.equal(computeDragBodyTiltDeg(-100), -9);
});

test('Achievement deduplicator prevents hydration noise and duplicate rapid triggers', () => {
  const dedup = createAchievementDeduplicator({ windowMs: 10_000 });

  dedup.setHydrating(true);
  assert.equal(dedup.shouldAccept('task:1', 1000), false);
  dedup.setHydrating(false);

  assert.equal(dedup.shouldAccept('task:1', 2000), true);
  assert.equal(dedup.shouldAccept('task:1', 5000), false, 'Duplicate within window rejected');
  assert.equal(dedup.shouldAccept('task:2', 5500), true, 'Distinct task accepted');
  assert.equal(dedup.shouldAccept('task:1', 15_000), true, 'Accepted after dedup window expires');

  // Top-level emitter returns boolean cleanly without throwing in SSR/Node
  assert.equal(
    emitKaiAchievement({ type: 'celebrate', reason: 'unit_test', dedupKey: `unit:${Date.now()}` }),
    true
  );
});

test('KAI behavior & animations run 100% locally with reduced-motion CSS guards', () => {
  const css = fs.readFileSync(
    path.join(ROOT_DIR, 'src', 'components', 'kai', 'kaiAnimations.css'),
    'utf8'
  );
  const beh = fs.readFileSync(path.join(ROOT_DIR, 'src', 'utils', 'kaiBehavior.js'), 'utf8');
  assert.equal(/\bfetch\s*\(|sarvam\.ai/i.test(beh), false);
  assert.ok(css.includes('prefers-reduced-motion: reduce'));
  assert.ok(css.includes('.kai-fin-left'));
  assert.ok(css.includes('.kai-body-settle'));
  assert.ok(css.includes('.kai-spark'));
});
