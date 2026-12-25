/**
 * Account-scoped, versioned personalization store & presets for KAI-01.
 * Runs 100% locally in browser storage with strict validation and default fallbacks.
 * Zero network or AI API calls.
 */

export const KAI_PREFS_VERSION = 1;
export const KAI_PREFS_STORAGE_PREFIX = 'kairo_kai_prefs_v1:';
export const KAI_POS_STORAGE_PREFIX = 'kairo_kai_pos_v1:';

export const KAI_BASE_WIDGET_SIZE = 74;
export const KAI_MIN_SIZE_PCT = 60;
export const KAI_MAX_SIZE_PCT = 140;
export const KAI_MOBILE_MAX_SIZE_PCT = 110;

export const KAI_COLOR_PRESETS = [
  {
    id: 'original',
    name: 'Original',
    tagline: 'Metallic cream, slate-blue & mint CRT',
    shellColor: '#E8D8C9',
    lowerBodyColor: '#52688A',
    eyeColor: '#C2FFD4',
    ledGlowColor: '#7CFFB2',
  },
  {
    id: 'midnight',
    name: 'Midnight',
    tagline: 'Graphite chassis, dark steel & ice-blue CRT',
    shellColor: '#4A5058',
    lowerBodyColor: '#252A32',
    eyeColor: '#BCE6FF',
    ledGlowColor: '#62C6FF',
  },
  {
    id: 'arctic',
    name: 'Arctic',
    tagline: 'Pearl-white shell, cool-blue & cyan CRT',
    shellColor: '#F2F4F8',
    lowerBodyColor: '#678BB8',
    eyeColor: '#B8FFF8',
    ledGlowColor: '#3EE8DF',
  },
  {
    id: 'cyber',
    name: 'Cyber',
    tagline: 'Titanium-gray chassis, dark purple & violet CRT',
    shellColor: '#78808C',
    lowerBodyColor: '#4A356B',
    eyeColor: '#E4C8FF',
    ledGlowColor: '#B46EFF',
  },
  {
    id: 'vintage',
    name: 'Vintage',
    tagline: 'Warm beige shell, olive-gray & amber CRT',
    shellColor: '#DFC8A6',
    lowerBodyColor: '#5E644F',
    eyeColor: '#FFE1A3',
    ledGlowColor: '#FFB338',
  },
  {
    id: 'rose',
    name: 'Rose',
    tagline: 'Soft rose metallic, muted mauve & pink CRT',
    shellColor: '#EAD2D6',
    lowerBodyColor: '#7D5C6B',
    eyeColor: '#FFD1E8',
    ledGlowColor: '#FF78B8',
  },
];

export const KAI_SWATCHES = {
  shell: ['#E8D8C9', '#4A5058', '#F2F4F8', '#78808C', '#DFC8A6', '#EAD2D6', '#D5E2D9', '#2E3440'],
  lowerBody: ['#52688A', '#252A32', '#678BB8', '#4A356B', '#5E644F', '#7D5C6B', '#3E5A68', '#8C523B'],
  eyes: ['#C2FFD4', '#BCE6FF', '#B8FFF8', '#E4C8FF', '#FFE1A3', '#FFD1E8', '#FFFFFF', '#FDE047'],
  ledGlow: ['#7CFFB2', '#62C6FF', '#3EE8DF', '#B46EFF', '#FFB338', '#FF78B8', '#F3701E', '#34D399'],
};

export const KAI_MOVEMENT_PERSONALITIES = {
  relaxed: {
    id: 'relaxed',
    label: 'Relaxed',
    description: 'Calm stationary presence; roams every 3–5 min with minimal expressions',
    roamIntervalMs: 240_000,
    roamRangeMs: [180_000, 300_000],
    glanceRangeMs: [45_000, 85_000],
    minorMoveRangeMs: [45_000, 90_000],
    playfulRangeMs: [240_000, 360_000],
    transitionDurationSec: 3.0,
    restTimeoutMs: 180_000,
    minActionGapMs: 20_000,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'Natural idle pace; roams every 90–180s with subtle glances',
    roamIntervalMs: 135_000,
    roamRangeMs: [90_000, 180_000],
    glanceRangeMs: [20_000, 45_000],
    minorMoveRangeMs: [30_000, 60_000],
    playfulRangeMs: [120_000, 240_000],
    transitionDurationSec: 2.2,
    restTimeoutMs: 180_000,
    minActionGapMs: 14_000,
  },
  playful: {
    id: 'playful',
    label: 'Playful',
    description: 'Slightly livelier curiosity; roams every 45–90s without distracting',
    roamIntervalMs: 68_000,
    roamRangeMs: [45_000, 90_000],
    glanceRangeMs: [16_000, 34_000],
    minorMoveRangeMs: [24_000, 48_000],
    playfulRangeMs: [75_000, 150_000],
    transitionDurationSec: 1.5,
    restTimeoutMs: 210_000,
    minActionGapMs: 10_000,
  },
};

export const KAI_HOME_POSITIONS = [
  { id: 'bottom-right', label: 'Bottom Right' },
  { id: 'bottom-left', label: 'Bottom Left' },
  { id: 'top-right', label: 'Top Right' },
  { id: 'top-left', label: 'Top Left' },
];

export const KAI_TOOLBAR_STYLES = [
  { id: 'frosted', label: 'Frosted' },
  { id: 'solid', label: 'Solid' },
  { id: 'subtle', label: 'Subtle' },
];

export const KAI_PREVIEW_EXPRESSIONS = [
  { id: 'idle', label: 'Idle' },
  { id: 'curious', label: 'Curious' },
  { id: 'listening', label: 'Listening' },
  { id: 'thinking', label: 'Thinking' },
  { id: 'celebrate', label: 'Happy' },
  { id: 'focus', label: 'Focus' },
  { id: 'sleeping', label: 'Sleeping' },
  { id: 'error', label: 'Error' },
];

export const DEFAULT_KAI_PREFERENCES = Object.freeze({
  version: KAI_PREFS_VERSION,
  presetId: 'original',
  shellColor: KAI_COLOR_PRESETS[0].shellColor,
  lowerBodyColor: KAI_COLOR_PRESETS[0].lowerBodyColor,
  eyeColor: KAI_COLOR_PRESETS[0].eyeColor,
  ledGlowColor: KAI_COLOR_PRESETS[0].ledGlowColor,
  sizePct: 100,
  roamingEnabled: true,
  movementPersonality: 'balanced',
  cursorFollowEyes: true,
  blinkingEnabled: true,
  ledGlowIntensity: 80,
  hoverShadowEnabled: true,
  floatingAnimationEnabled: true,
  homePosition: 'bottom-right',
  toolbarStyle: 'frosted',
  visible: true,
});

const VALID_PRESET_IDS = new Set([...KAI_COLOR_PRESETS.map((p) => p.id), 'custom']);
const VALID_PERSONALITIES = new Set(Object.keys(KAI_MOVEMENT_PERSONALITIES));
const VALID_HOME_POSITIONS = new Set(KAI_HOME_POSITIONS.map((h) => h.id));
const VALID_TOOLBAR_STYLES = new Set(KAI_TOOLBAR_STYLES.map((t) => t.id));

export function isValidHexColor(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim());
}

export function normalizeHexColor(value, fallback) {
  return isValidHexColor(value) ? value.trim().toUpperCase() : fallback;
}

export function hexToRgb(hex) {
  const safe = normalizeHexColor(hex, '#E8D8C9').slice(1);
  return {
    r: parseInt(safe.slice(0, 2), 16),
    g: parseInt(safe.slice(2, 4), 16),
    b: parseInt(safe.slice(4, 6), 16),
  };
}

export function mixHexColors(hexA, hexB, weightB = 0.5) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, Number(weightB) || 0));
  const mix = (c1, c2) => Math.round(c1 * (1 - w) + c2 * w);
  const toHex = (n) => n.toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(mix(a.r, b.r))}${toHex(mix(a.g, b.g))}${toHex(mix(a.b, b.b))}`;
}

/**
 * Derives 3-stop shell metallic gradients and lower-body shading from chosen colors,
 * preserving the approved Original KAI-01 gradient stops verbatim when unmodified.
 */
export function deriveKaiSvgPalette(prefs = DEFAULT_KAI_PREFERENCES) {
  const shell = normalizeHexColor(prefs?.shellColor, DEFAULT_KAI_PREFERENCES.shellColor);
  const lower = normalizeHexColor(prefs?.lowerBodyColor, DEFAULT_KAI_PREFERENCES.lowerBodyColor);
  const eye = normalizeHexColor(prefs?.eyeColor, DEFAULT_KAI_PREFERENCES.eyeColor);
  const glow = normalizeHexColor(prefs?.ledGlowColor, DEFAULT_KAI_PREFERENCES.ledGlowColor);

  const isDefaultShell = shell === '#E8D8C9';
  const isDefaultLower = lower === '#52688A';

  const shellRgb = hexToRgb(shell);
  const shellLuminance = (0.299 * shellRgb.r + 0.587 * shellRgb.g + 0.114 * shellRgb.b) / 255;

  return {
    shellStops: isDefaultShell
      ? ['#F4E7DA', '#E8D8C9', '#CBB7A4']
      : [
          mixHexColors(shell, '#FFFFFF', 0.24),
          shell,
          mixHexColors(shell, '#181A1D', 0.24),
        ],
    lowerStops: isDefaultLower
      ? ['#5D7496', '#435672']
      : [
          mixHexColors(lower, '#FFFFFF', 0.14),
          mixHexColors(lower, '#111418', 0.22),
        ],
    finFill: isDefaultLower ? '#556D90' : mixHexColors(lower, '#FFFFFF', 0.06),
    finRim: mixHexColors(shell, '#FFFFFF', 0.15),
    antennaBar: isDefaultLower ? '#4B607F' : mixHexColors(lower, '#181A1D', 0.08),
    eyeBaseColor: eye,
    ledGlowColor: glow,
    antennaHalo: mixHexColors(glow, '#FFFFFF', 0.2),
    shadowRing: mixHexColors(glow, '#2A4035', 0.42),
    shadowStroke: mixHexColors(glow, '#2E473B', 0.3),
    thrusterBar: mixHexColors(glow, '#FFFFFF', 0.12),
    ventInk: isDefaultShell
      ? '#2D2926'
      : shellLuminance < 0.48
        ? mixHexColors(shell, '#FFFFFF', 0.68)
        : mixHexColors(shell, '#141619', 0.72),
  };
}

export function detectMatchingPresetId({ shellColor, lowerBodyColor, eyeColor, ledGlowColor }) {
  const s = normalizeHexColor(shellColor, '');
  const l = normalizeHexColor(lowerBodyColor, '');
  const e = normalizeHexColor(eyeColor, '');
  const g = normalizeHexColor(ledGlowColor, '');
  const found = KAI_COLOR_PRESETS.find(
    (p) =>
      p.shellColor.toUpperCase() === s &&
      p.lowerBodyColor.toUpperCase() === l &&
      p.eyeColor.toUpperCase() === e &&
      p.ledGlowColor.toUpperCase() === g
  );
  return found ? found.id : 'custom';
}

export function sanitizeKaiPreferences(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_KAI_PREFERENCES };
  }
  const numSize = Number(raw.sizePct);
  const sizePct = Number.isFinite(numSize)
    ? Math.max(KAI_MIN_SIZE_PCT, Math.min(KAI_MAX_SIZE_PCT, Math.round(numSize)))
    : DEFAULT_KAI_PREFERENCES.sizePct;

  const numGlow = Number(raw.ledGlowIntensity);
  const ledGlowIntensity = Number.isFinite(numGlow)
    ? Math.max(20, Math.min(100, Math.round(numGlow)))
    : DEFAULT_KAI_PREFERENCES.ledGlowIntensity;

  const shellColor = normalizeHexColor(raw.shellColor, DEFAULT_KAI_PREFERENCES.shellColor);
  const lowerBodyColor = normalizeHexColor(raw.lowerBodyColor, DEFAULT_KAI_PREFERENCES.lowerBodyColor);
  const eyeColor = normalizeHexColor(raw.eyeColor, DEFAULT_KAI_PREFERENCES.eyeColor);
  const ledGlowColor = normalizeHexColor(raw.ledGlowColor, DEFAULT_KAI_PREFERENCES.ledGlowColor);

  const detectedPreset = detectMatchingPresetId({
    shellColor,
    lowerBodyColor,
    eyeColor,
    ledGlowColor,
  });
  const presetId =
    typeof raw.presetId === 'string' && VALID_PRESET_IDS.has(raw.presetId)
      ? detectedPreset
      : detectedPreset;

  return {
    version: KAI_PREFS_VERSION,
    presetId,
    shellColor,
    lowerBodyColor,
    eyeColor,
    ledGlowColor,
    sizePct,
    roamingEnabled:
      typeof raw.roamingEnabled === 'boolean'
        ? raw.roamingEnabled
        : DEFAULT_KAI_PREFERENCES.roamingEnabled,
    movementPersonality: VALID_PERSONALITIES.has(raw.movementPersonality)
      ? raw.movementPersonality
      : DEFAULT_KAI_PREFERENCES.movementPersonality,
    cursorFollowEyes:
      typeof raw.cursorFollowEyes === 'boolean'
        ? raw.cursorFollowEyes
        : DEFAULT_KAI_PREFERENCES.cursorFollowEyes,
    blinkingEnabled:
      typeof raw.blinkingEnabled === 'boolean'
        ? raw.blinkingEnabled
        : DEFAULT_KAI_PREFERENCES.blinkingEnabled,
    ledGlowIntensity,
    hoverShadowEnabled:
      typeof raw.hoverShadowEnabled === 'boolean'
        ? raw.hoverShadowEnabled
        : DEFAULT_KAI_PREFERENCES.hoverShadowEnabled,
    floatingAnimationEnabled:
      typeof raw.floatingAnimationEnabled === 'boolean'
        ? raw.floatingAnimationEnabled
        : DEFAULT_KAI_PREFERENCES.floatingAnimationEnabled,
    homePosition: VALID_HOME_POSITIONS.has(raw.homePosition)
      ? raw.homePosition
      : DEFAULT_KAI_PREFERENCES.homePosition,
    toolbarStyle: VALID_TOOLBAR_STYLES.has(raw.toolbarStyle)
      ? raw.toolbarStyle
      : DEFAULT_KAI_PREFERENCES.toolbarStyle,
    visible:
      typeof raw.visible === 'boolean' ? raw.visible : DEFAULT_KAI_PREFERENCES.visible,
  };
}

export function getKaiAccountScope(authUserId) {
  const clean = String(authUserId || '').trim();
  return clean && clean !== 'anon' ? clean : 'anon';
}

export function getKaiPrefsStorageKey(authUserId) {
  return `${KAI_PREFS_STORAGE_PREFIX}${getKaiAccountScope(authUserId)}`;
}

export function getKaiPosStorageKey(authUserId) {
  return `${KAI_POS_STORAGE_PREFIX}${getKaiAccountScope(authUserId)}`;
}

export function loadKaiPreferences(authUserId) {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_KAI_PREFERENCES };
    const scope = getKaiAccountScope(authUserId);
    const raw = localStorage.getItem(getKaiPrefsStorageKey(scope));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Number(parsed.version) !== KAI_PREFS_VERSION) {
        return { ...DEFAULT_KAI_PREFERENCES };
      }
      return sanitizeKaiPreferences(parsed);
    }
    // Preserve pre-Studio guest visibility setting if present
    if (scope === 'anon' && localStorage.getItem('kairo_kai_visible_v1') === 'false') {
      return { ...DEFAULT_KAI_PREFERENCES, visible: false };
    }
  } catch {}
  return { ...DEFAULT_KAI_PREFERENCES };
}

export function saveKaiPreferences(authUserId, prefs) {
  const clean = sanitizeKaiPreferences(prefs);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(getKaiPrefsStorageKey(authUserId), JSON.stringify(clean));
    }
  } catch {}
  return clean;
}

export function resetKaiPreferences(authUserId) {
  const defaults = { ...DEFAULT_KAI_PREFERENCES };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(getKaiPrefsStorageKey(authUserId), JSON.stringify(defaults));
      localStorage.removeItem(getKaiPosStorageKey(authUserId));
    }
  } catch {}
  return defaults;
}

/**
 * Computes rendered SVG pixel size, applying mobile bounds so larger desktop sizes
 * cannot crowd mobile screens.
 */
export function computeKaiRenderedSize(sizePct = 100, viewportWidth = 1280) {
  const safePct = Math.max(
    KAI_MIN_SIZE_PCT,
    Math.min(KAI_MAX_SIZE_PCT, Number(sizePct) || 100)
  );
  const effectivePct =
    viewportWidth < 768 ? Math.min(safePct, KAI_MOBILE_MAX_SIZE_PCT) : safePct;
  return Math.max(44, Math.min(108, Math.round((KAI_BASE_WIDGET_SIZE * effectivePct) / 100)));
}

export function computeKaiHomePosition({
  homePosition = 'bottom-right',
  widgetSize = KAI_BASE_WIDGET_SIZE,
  viewportWidth = 1280,
  viewportHeight = 840,
}) {
  const isMobile = viewportWidth < 768;
  const padX = isMobile ? 12 : 24;
  const topMinY = isMobile ? 108 : 78;
  const bottomMaxY = Math.max(topMinY, viewportHeight - widgetSize - (isMobile ? 14 : 24));
  const rightMaxX = Math.max(padX, viewportWidth - widgetSize - padX);

  switch (homePosition) {
    case 'bottom-left':
      return { x: padX, y: bottomMaxY };
    case 'top-right':
      return { x: rightMaxX, y: topMinY };
    case 'top-left':
      return { x: padX, y: topMinY };
    case 'bottom-right':
    default:
      return { x: rightMaxX, y: bottomMaxY };
  }
}

export function clampKaiPosition(pos, widgetSize = KAI_BASE_WIDGET_SIZE, viewportWidth = 1280, viewportHeight = 840) {
  const maxX = Math.max(12, viewportWidth - widgetSize - 12);
  const maxY = Math.max(64, viewportHeight - widgetSize - 14);
  return {
    x: Math.max(12, Math.min(maxX, Math.round(Number(pos?.x) || 12))),
    y: Math.max(64, Math.min(maxY, Math.round(Number(pos?.y) || 64))),
  };
}
