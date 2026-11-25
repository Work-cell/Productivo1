/**
 * Theme state: light, dark, or follow the system.
 *
 * Kept out of React for the first paint. A theme applied after React mounts
 * means one frame of the wrong colours, which is very visible when someone
 * chose dark and gets a flash of cream. `applyStoredTheme` runs from an inline
 * script in index.html before the body renders; React then adopts the same
 * state so the toggle and the DOM agree.
 */

export type ThemeMode = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

/**
 * Accent names. Each maps to a `[data-accent]` block in index.css which sets
 * the HSL triad used by `primary`, `ring`, and the sidebar highlight.
 */
export const ACCENTS = [
  { id: 'teal', label: 'Teal', swatch: '#287867' },
  { id: 'forest', label: 'Forest', swatch: '#2f7a4f' },
  { id: 'ocean', label: 'Ocean', swatch: '#2b6c99' },
  { id: 'indigo', label: 'Indigo', swatch: '#4a4fa6' },
  { id: 'plum', label: 'Plum', swatch: '#8a4f9e' },
  { id: 'rose', label: 'Rose', swatch: '#b5486a' },
  { id: 'amber', label: 'Amber', swatch: '#a86e1f' },
  { id: 'slate', label: 'Slate', swatch: '#4a5566' },
] as const;

export type AccentId = (typeof ACCENTS)[number]['id'];

export const THEME_STORAGE_KEY = 'productivio:student-theme';
export const ACCENT_STORAGE_KEY = 'productivio:student-accent';
/** Mirrors the theme choice to <meta name="theme-color">. */
export const THEME_COLOR: Record<ResolvedTheme, string> = {
  light: '#faf7f0',
  dark: '#161d2a',
};

export function isAccentId(value: unknown): value is AccentId {
  return typeof value === 'string' && ACCENTS.some(accent => accent.id === value);
}

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'dark' || value === 'system';
}

/** Reads a value, tolerating storage being unavailable (private mode, etc). */
function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // A blocked write only costs the preference, never the planner.
  }
}

export function storedThemeMode(): ThemeMode {
  const value = read(THEME_STORAGE_KEY);
  return isThemeMode(value) ? value : 'system';
}

export function storedAccent(): AccentId {
  const value = read(ACCENT_STORAGE_KEY);
  return isAccentId(value) ? value : 'teal';
}

export function systemPrefersDark(): boolean {
  return typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false;
}

export function resolveTheme(mode: ThemeMode, prefersDark = systemPrefersDark()): ResolvedTheme {
  if (mode === 'system') return prefersDark ? 'dark' : 'light';
  return mode;
}

/**
 * Writes the resolved theme onto <html>. `color-scheme` matters too: it tells
 * the browser to draw scrollbars, form controls, and the caret in the matching
 * shade, which no amount of CSS on our own elements can fix.
 */
export function applyTheme(resolved: ResolvedTheme, accent: AccentId) {
  const root = document.documentElement;
  root.classList.toggle('dark', resolved === 'dark');
  root.dataset.accent = accent;
  root.style.colorScheme = resolved;

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLOR[resolved]);
}

export function saveThemeMode(mode: ThemeMode) {
  write(THEME_STORAGE_KEY, mode);
}

export function saveAccent(accent: AccentId) {
  write(ACCENT_STORAGE_KEY, accent);
}
