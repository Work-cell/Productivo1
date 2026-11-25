import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  ACCENTS,
  applyTheme,
  isAccentId,
  isThemeMode,
  resolveTheme,
  saveAccent,
  saveThemeMode,
  storedAccent,
  storedThemeMode,
  systemPrefersDark,
  THEME_STORAGE_KEY,
  ACCENT_STORAGE_KEY,
  type AccentId,
  type ResolvedTheme,
  type ThemeMode,
} from './theme';

type ThemeContextValue = {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  accent: AccentId;
  setMode: (mode: ThemeMode) => void;
  setAccent: (accent: AccentId) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * Holds theme state and keeps <html> in step with it.
 *
 * The initial DOM classes are already applied by the inline script in
 * index.html, so this must *adopt* what is on the document rather than decide
 * again — otherwise the first render could disagree with the painted page.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(() => storedThemeMode());
  const [accent, setAccentState] = useState<AccentId>(() => storedAccent());
  const [prefersDark, setPrefersDark] = useState<boolean>(() => systemPrefersDark());

  // Follow the OS while in system mode, without a reload.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => setPrefersDark(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const resolved = resolveTheme(mode, prefersDark);

  useEffect(() => {
    applyTheme(resolved, accent);
  }, [resolved, accent]);

  // Another tab changing the theme should win here too.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY) {
        const next = isThemeMode(event.newValue) ? event.newValue : 'system';
        setModeState(next);
      }
      if (event.key === ACCENT_STORAGE_KEY && isAccentId(event.newValue)) {
        setAccentState(event.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    saveThemeMode(next);
  }, []);

  const setAccent = useCallback((next: AccentId) => {
    setAccentState(next);
    saveAccent(next);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({ mode, resolved, accent, setMode, setAccent }),
    [mode, resolved, accent, setMode, setAccent],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/**
 * Falls back to a working no-op outside the provider so a component can be
 * rendered in isolation (tests, previews) without crashing on a missing
 * context.
 */
export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (context) return context;
  return {
    mode: 'system',
    resolved: systemPrefersDark() ? 'dark' : 'light',
    accent: 'teal',
    setMode: () => {},
    setAccent: () => {},
  };
}

/** Exported for the settings UI, so the list and the CSS cannot drift apart. */
export { ACCENTS };
