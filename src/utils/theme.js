// KAIRO V2.0 Theme & Density Manager (persists preferences locally)

export const THEME_OPTIONS = [
  {
    id: 'american-retro',
    name: 'American Retro',
    description: 'Warm cream, slate blue & crisp orange accents (Default)',
  },
  {
    id: 'classic-mono',
    name: 'Classic Monochrome',
    description: 'Original 1-bit high-contrast Macintosh desktop styling',
  },
  {
    id: 'midnight-retro',
    name: 'Midnight Retro',
    description: 'Low-glare dark workstation with warm cream ink',
  },
];

export const DENSITY_OPTIONS = [
  { id: 'comfortable', name: 'Comfortable', description: 'Spacious workstation padding' },
  { id: 'compact', name: 'Compact', description: 'Tighter spacing for dense workflows' },
];

const THEME_KEY = 'kairo_theme_v2';
const DENSITY_KEY = 'kairo_density_v2';

export function getSavedTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (THEME_OPTIONS.some((t) => t.id === saved)) return saved;
  } catch {}
  return 'american-retro';
}

export function getSavedDensity() {
  try {
    const saved = localStorage.getItem(DENSITY_KEY);
    if (DENSITY_OPTIONS.some((d) => d.id === saved)) return saved;
  } catch {}
  return 'comfortable';
}

export function applyThemePreferences(themeId, densityId) {
  const safeTheme = THEME_OPTIONS.some((t) => t.id === themeId) ? themeId : 'american-retro';
  const safeDensity = DENSITY_OPTIONS.some((d) => d.id === densityId) ? densityId : 'comfortable';

  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', safeTheme);
    document.documentElement.setAttribute('data-density', safeDensity);
  }

  try {
    localStorage.setItem(THEME_KEY, safeTheme);
    localStorage.setItem(DENSITY_KEY, safeDensity);
  } catch {}

  return { theme: safeTheme, density: safeDensity };
}
