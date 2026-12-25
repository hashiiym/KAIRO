import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_KAI_PREFERENCES,
  KAI_COLOR_PRESETS,
  KAI_MOVEMENT_PERSONALITIES,
  KAI_PREVIEW_EXPRESSIONS,
  clampKaiPosition,
  computeKaiHomePosition,
  computeKaiRenderedSize,
  deriveKaiSvgPalette,
  detectMatchingPresetId,
  loadKaiPreferences,
  resetKaiPreferences,
  sanitizeKaiPreferences,
  saveKaiPreferences,
} from '../src/utils/kaiPreferences.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function withMockStorage(fn) {
  const store = new Map();
  const prev = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  try {
    return fn(store);
  } finally {
    globalThis.localStorage = prev;
  }
}

test('KAI Studio defines 6 color presets with Original default and preserves authentic gradients', () => {
  assert.equal(KAI_COLOR_PRESETS.length, 6);
  assert.deepEqual(
    KAI_COLOR_PRESETS.map((p) => p.id),
    ['original', 'midnight', 'arctic', 'cyber', 'vintage', 'rose']
  );
  assert.equal(DEFAULT_KAI_PREFERENCES.presetId, 'original');
  assert.equal(KAI_PREVIEW_EXPRESSIONS.length, 8);
  assert.deepEqual(Object.keys(KAI_MOVEMENT_PERSONALITIES), ['relaxed', 'balanced', 'playful']);

  const origPal = deriveKaiSvgPalette(DEFAULT_KAI_PREFERENCES);
  assert.deepEqual(origPal.shellStops, ['#F4E7DA', '#E8D8C9', '#CBB7A4']);
  assert.deepEqual(origPal.lowerStops, ['#5D7496', '#435672']);

  // Midnight dark shell switches vent nameplate ink for high contrast
  const midnight = KAI_COLOR_PRESETS.find((p) => p.id === 'midnight');
  const midPal = deriveKaiSvgPalette(midnight);
  assert.equal(midPal.shellStops.length, 3);
  assert.notEqual(midPal.ventInk, '#2D2926');
});

test('sanitizeKaiPreferences validates colors, bounds, enums, and restores defaults cleanly', () => {
  const bad = sanitizeKaiPreferences({
    presetId: 'not-real',
    shellColor: 'javascript:alert(1)',
    lowerBodyColor: '#ZZZZZZ',
    eyeColor: '#ff00aa',
    ledGlowColor: '#123456',
    sizePct: 999,
    ledGlowIntensity: -10,
    movementPersonality: 'chaos',
    homePosition: 'center',
    toolbarStyle: 'glass99',
    roamingEnabled: 'yes',
    visible: false,
  });

  assert.equal(bad.shellColor, DEFAULT_KAI_PREFERENCES.shellColor);
  assert.equal(bad.lowerBodyColor, DEFAULT_KAI_PREFERENCES.lowerBodyColor);
  assert.equal(bad.eyeColor, '#FF00AA');
  assert.equal(bad.ledGlowColor, '#123456');
  assert.equal(bad.presetId, 'custom');
  assert.equal(bad.sizePct, 140);
  assert.equal(bad.ledGlowIntensity, 20);
  assert.equal(bad.movementPersonality, 'balanced');
  assert.equal(bad.homePosition, 'bottom-right');
  assert.equal(bad.toolbarStyle, 'frosted');
  assert.equal(bad.roamingEnabled, true);
  assert.equal(bad.visible, false);

  assert.equal(detectMatchingPresetId(KAI_COLOR_PRESETS[2]), 'arctic');
});

test('KAI preferences isolate authenticated accounts and guest storage and reset cleanly', () => {
  withMockStorage((store) => {
    const cyber = KAI_COLOR_PRESETS.find((p) => p.id === 'cyber');
    saveKaiPreferences('user-alpha', {
      ...DEFAULT_KAI_PREFERENCES,
      presetId: cyber.id,
      shellColor: cyber.shellColor,
      lowerBodyColor: cyber.lowerBodyColor,
      eyeColor: cyber.eyeColor,
      ledGlowColor: cyber.ledGlowColor,
      sizePct: 125,
      movementPersonality: 'playful',
    });

    saveKaiPreferences('anon', {
      ...DEFAULT_KAI_PREFERENCES,
      sizePct: 75,
    });

    // Account B & guest must not inherit Account A customizations
    const userBLoaded = loadKaiPreferences('user-beta');
    assert.equal(userBLoaded.presetId, 'original');
    assert.equal(userBLoaded.sizePct, 100);

    const anonLoaded = loadKaiPreferences('anon');
    assert.equal(anonLoaded.sizePct, 75);
    assert.equal(anonLoaded.presetId, 'original');

    const userALoaded = loadKaiPreferences('user-alpha');
    assert.equal(userALoaded.presetId, 'cyber');
    assert.equal(userALoaded.sizePct, 125);
    assert.equal(userALoaded.movementPersonality, 'playful');

    // Corrupted JSON or wrong version restores safe defaults
    store.set('kairo_kai_prefs_v1:corrupt', '{bad-json');
    assert.deepEqual(loadKaiPreferences('corrupt'), DEFAULT_KAI_PREFERENCES);
    store.set('kairo_kai_prefs_v1:old', JSON.stringify({ version: 99, sizePct: 60 }));
    assert.deepEqual(loadKaiPreferences('old'), DEFAULT_KAI_PREFERENCES);

    // Reset restores defaults cleanly
    const reset = resetKaiPreferences('user-alpha');
    assert.deepEqual(reset, DEFAULT_KAI_PREFERENCES);
    assert.deepEqual(loadKaiPreferences('user-alpha'), DEFAULT_KAI_PREFERENCES);
  });
});

test('Size scaling, mobile size limits, home corners & clamping respect viewport bounds', () => {
  assert.equal(computeKaiRenderedSize(100, 1280), 74);
  assert.equal(computeKaiRenderedSize(60, 1280), 44);
  assert.equal(computeKaiRenderedSize(140, 1280), 104);
  // Mobile caps >=110% cleanly so large desktop sizes cannot crowd mobile viewports
  assert.equal(computeKaiRenderedSize(140, 390), computeKaiRenderedSize(110, 390));

  for (const hp of ['bottom-right', 'bottom-left', 'top-right', 'top-left']) {
    const pos = computeKaiHomePosition({
      homePosition: hp,
      widgetSize: 104,
      viewportWidth: 360,
      viewportHeight: 740,
    });
    const clamped = clampKaiPosition(pos, 104, 360, 740);
    assert.ok(clamped.x >= 12 && clamped.x + 104 <= 360 - 12);
    assert.ok(clamped.y >= 64 && clamped.y + 104 <= 740 - 14);
  }
});

test('KAI Studio components trigger zero external network or Sarvam AI requests', () => {
  const files = [
    path.join(ROOT_DIR, 'src', 'utils', 'kaiPreferences.js'),
    path.join(ROOT_DIR, 'src', 'components', 'kai', 'KaiCompanionSvg.jsx'),
    path.join(ROOT_DIR, 'src', 'components', 'kai', 'KaiFloatingCompanion.jsx'),
    path.join(ROOT_DIR, 'src', 'components', 'kai', 'KaiStudioModal.jsx'),
  ];
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    assert.equal(/\bfetch\s*\(|sarvam\.ai/i.test(src), false, `Unexpected network call in ${f}`);
  }
});
