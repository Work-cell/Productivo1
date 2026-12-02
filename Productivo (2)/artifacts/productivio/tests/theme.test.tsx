// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../src/lib/theme-provider';
import App from '../src/App';
import {
  APPEARANCE_STORAGE_KEY,
  ACCENT_STORAGE_KEY,
  PALETTE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  isAccentId,
  isAppearanceStyle,
  isPaletteId,
  isThemeMode,
  resolveTheme,
  storedAccent,
  storedAppearance,
  storedPalette,
  storedThemeMode,
} from '../src/lib/theme';

vi.mock('@clerk/react', () => ({
  useUser: () => ({
    isLoaded: true,
    isSignedIn: true,
    user: {
      id: 'theme-test-user',
      fullName: 'Riley Student',
      primaryEmailAddress: { emailAddress: 'riley@example.edu' },
    },
  }),
  useClerk: () => ({ signOut: vi.fn() }),
}));

vi.mock('@/components/auth/ClerkAuthProvider', () => ({
  SignInPage: () => null,
  SignUpPage: () => null,
}));

const USER = 'theme-test-user';
const prefix = `productivio:student:${encodeURIComponent(USER)}:`;

function seedPlanner() {
  window.localStorage.setItem(`${prefix}tasks`, JSON.stringify([]));
  window.localStorage.setItem(`${prefix}events`, JSON.stringify([]));
  window.localStorage.setItem(`${prefix}projects`, JSON.stringify([]));
  window.localStorage.setItem(`${prefix}focus-mode`, 'false');
  window.localStorage.setItem(`${prefix}dense-layout`, 'false');
  window.localStorage.setItem(`${prefix}week-start`, 'monday');
}

beforeEach(() => {
  window.localStorage.clear();
  seedPlanner();
  document.documentElement.classList.remove('dark');
  delete document.documentElement.dataset.accent;
  delete document.documentElement.dataset.palette;
  delete document.documentElement.dataset.appearance;
  window.innerWidth = 1440;
  window.innerHeight = 900;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  // `stubGlobal` is not undone by restoreAllMocks, and a leaked dark-mode
  // matchMedia would silently change which theme later tests start in.
  vi.unstubAllGlobals();
});

function renderApp(route = '/') {
  window.history.pushState({}, '', route);
  return render(
    <ThemeProvider>
      <App />
    </ThemeProvider>,
  );
}

/* ------------------------------ pure helpers ------------------------------ */

describe('theme helpers', () => {
  it('resolves system to the device preference', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('keeps an explicit choice regardless of the device', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('makes transparent mode follow the device for base contrast', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('only accepts known modes and accents', () => {
    expect(isThemeMode('dark')).toBe(true);
    expect(isThemeMode('transparent')).toBe(false);
    expect(isThemeMode('dusk')).toBe(false);
    expect(isThemeMode(null)).toBe(false);
    expect(isAppearanceStyle('glass')).toBe(true);
    expect(isAppearanceStyle('transparent')).toBe(false);
    expect(isPaletteId('winter')).toBe(true);
    expect(isPaletteId('spring')).toBe(true);
    expect(isPaletteId('summer')).toBe(true);
    expect(isPaletteId('autumn')).toBe(true);
    expect(isAccentId('plum')).toBe(true);
    expect(isAccentId('neon')).toBe(false);
  });

  it('defaults to system and blue when nothing is stored', () => {
    expect(storedThemeMode()).toBe('system');
    expect(storedAccent()).toBe('ocean');
    expect(storedPalette()).toBe('classic');
    expect(storedAppearance()).toBe('solid');
  });

  /** A stale or hand-edited value must not leave the UI in a broken palette. */
  it('falls back when stored values are unrecognised', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'midnight');
    window.localStorage.setItem(ACCENT_STORAGE_KEY, 'chartreuse');
    window.localStorage.setItem(PALETTE_STORAGE_KEY, 'autumn');
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, 'blurred');
    expect(storedThemeMode()).toBe('system');
    expect(storedAccent()).toBe('ocean');
    expect(storedPalette()).toBe('classic');
    expect(storedAppearance()).toBe('solid');
  });

  it('migrates the former transparent mode to system mode plus liquid glass', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'transparent');
    expect(storedThemeMode()).toBe('system');
    expect(storedAppearance()).toBe('glass');
  });
});

/* -------------------------------- provider -------------------------------- */

describe('theme provider', () => {
  it('applies the stored dark theme to the document', async () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    renderApp();

    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true));
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  it('applies the stored accent', async () => {
    window.localStorage.setItem(ACCENT_STORAGE_KEY, 'ocean');
    renderApp();

    await waitFor(() => expect(document.documentElement.dataset.accent).toBe('ocean'));
  });

  it('applies the stored winter palette', async () => {
    window.localStorage.setItem(PALETTE_STORAGE_KEY, 'winter');
    renderApp();

    await waitFor(() => expect(document.documentElement.dataset.palette).toBe('winter'));
  });

  it('applies liquid glass independently of the light theme', async () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, 'glass');
    renderApp();

    await waitFor(() => expect(document.documentElement.dataset.appearance).toBe('glass'));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('follows the device in system mode', async () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'system');
    // Pretend the OS prefers dark.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('dark'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));

    renderApp();
    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true));
  });
});

/* --------------------------------- header --------------------------------- */

describe('header toggle', () => {
  it('switches to dark and remembers the choice', async () => {
    renderApp('/tasks');

    const toggle = await screen.findByTestId('button-theme-toggle');
    expect(toggle.getAttribute('aria-label')).toBe('Switch to dark mode');

    fireEvent.click(toggle);

    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    // The button now offers the way back.
    await waitFor(() =>
      expect(screen.getByTestId('button-theme-toggle').getAttribute('aria-label')).toBe('Switch to light mode'),
    );
  });

  it('switches back to light', async () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    renderApp('/tasks');

    fireEvent.click(await screen.findByTestId('button-theme-toggle'));

    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(false));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });
});

/* -------------------------------- settings -------------------------------- */

describe('appearance settings', () => {
  it('marks the active theme as checked', async () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    renderApp('/settings');

    const dark = await screen.findByTestId('button-theme-dark');
    expect(dark.getAttribute('role')).toBe('radio');
    expect(dark.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('button-theme-light').getAttribute('aria-checked')).toBe('false');
    expect(screen.getByTestId('button-theme-system').getAttribute('aria-checked')).toBe('false');
  });

  it('choosing a theme updates the document and storage', async () => {
    renderApp('/settings');

    fireEvent.click(await screen.findByTestId('button-theme-dark'));

    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    await waitFor(() =>
      expect(screen.getByTestId('button-theme-dark').getAttribute('aria-checked')).toBe('true'),
    );
  });

  it('choosing liquid glass keeps light mode enabled', async () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
    renderApp('/settings');

    fireEvent.click(await screen.findByTestId('button-appearance-glass'));

    await waitFor(() => expect(document.documentElement.dataset.appearance).toBe('glass'));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(window.localStorage.getItem(APPEARANCE_STORAGE_KEY)).toBe('glass');
    expect(screen.getByTestId('button-appearance-glass').getAttribute('aria-checked')).toBe('true');
  });

  it('choosing an accent updates the document and storage', async () => {
    renderApp('/settings');

    fireEvent.click(await screen.findByTestId('button-accent-plum'));

    await waitFor(() => expect(document.documentElement.dataset.accent).toBe('plum'));
    expect(window.localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('plum');
    await waitFor(() =>
      expect(screen.getByTestId('button-accent-plum').getAttribute('aria-checked')).toBe('true'),
    );
  });

  it('choosing Winter applies and remembers the complete palette', async () => {
    renderApp('/settings');

    fireEvent.click(await screen.findByTestId('button-palette-winter'));

    await waitFor(() => expect(document.documentElement.dataset.palette).toBe('winter'));
    expect(window.localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('winter');
    expect(screen.getByTestId('button-palette-winter').getAttribute('aria-checked')).toBe('true');
  });

  it('lists every seasonal palette with an accessible name', async () => {
    renderApp('/settings');
    await screen.findByTestId('section-appearance');

    for (const id of ['classic', 'spring', 'summer', 'autumn', 'winter']) {
      const button = screen.getByTestId(`button-palette-${id}`);
      expect(button.getAttribute('aria-checked')).toBeTruthy();
      expect(button.getAttribute('role')).toBe('radio');
    }

    for (const id of ['teal', 'forest', 'ocean', 'indigo', 'plum', 'rose', 'amber', 'slate']) {
      const button = screen.getByTestId(`button-accent-${id}`);
      expect(button.getAttribute('aria-label')).toBeTruthy();
      expect(button.getAttribute('role')).toBe('radio');
    }
  });

  it('lists every accent with an accessible name', async () => {
    renderApp('/settings');
    await screen.findByTestId('section-appearance');

    for (const id of ['teal', 'forest', 'ocean', 'indigo', 'plum', 'rose', 'amber', 'slate']) {
      const button = screen.getByTestId(`button-accent-${id}`);
      expect(button.getAttribute('aria-label')).toBeTruthy();
      expect(button.getAttribute('role')).toBe('radio');
    }
  });
});

/* ------------------------------- guard rails ------------------------------ */

describe('stylesheets', () => {
  const css = readFileSync(path.resolve(__dirname, '../src/index.css'), 'utf8');

  /** Both palettes must define the same tokens or dark mode silently inherits light values. */
  it('defines every core token in both light and dark', () => {
    const rootBlock = css.slice(css.indexOf(':root {'), css.indexOf('.dark {'));
    const darkBlock = css.slice(css.indexOf('.dark {'));

    const tokens = [
      '--background', '--foreground', '--card', '--card-border', '--border',
      '--primary', '--primary-foreground', '--secondary', '--muted', '--muted-foreground',
      '--sidebar', '--sidebar-primary', '--sidebar-foreground',
    ];
    for (const token of tokens) {
      expect(rootBlock).toContain(`${token}:`);
      expect(darkBlock).toContain(`${token}:`);
    }
  });

  it('gives every semantic tone a dark override', () => {
    const darkBlock = css.slice(css.indexOf('.dark {'));
    const tones = [
      '--tone-danger-bg', '--tone-danger-text', '--tone-danger-border',
      '--tone-success-bg', '--tone-success-text',
      '--tone-warn-bg', '--tone-warn-text',
      '--tone-lilac-bg', '--tone-lilac-text',
      '--tone-coral-bg', '--tone-coral-text',
    ];
    for (const tone of tones) expect(darkBlock).toContain(`${tone}:`);
  });

  it('defines every event colour for both themes', () => {
    const darkBlock = css.slice(css.indexOf('.dark {'));
    for (const event of ['teal', 'coral', 'gold', 'lilac']) {
      expect(darkBlock).toContain(`--event-${event}-bg:`);
      expect(darkBlock).toContain(`--event-${event}-text:`);
    }
  });
});
