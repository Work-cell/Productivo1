# Productivio — theme, offline auth, and UI fixes

Drop these files into your `artifacts/productivio/` project. Paths below are
relative to that folder.

## Paste order

`App.tsx` here **replaces** the copies from `ui-audit-export/` and
`clerk-fallback-export/` — it already contains both sets of changes. If you
pasted those older files, overwrite them with these.

| File in this ZIP | Goes to |
| --- | --- |
| `index.css` | `src/index.css` |
| `index.html` | `index.html` |
| `main.tsx` | `src/main.tsx` |
| `App.tsx` | `src/App.tsx` |
| `vite.config.ts` | `vite.config.ts` |
| `lib/theme.ts` | `src/lib/theme.ts` |
| `lib/theme-provider.tsx` | `src/lib/theme-provider.tsx` |
| `lib/auth-config.ts` | `src/lib/auth-config.ts` |
| `lib/use-account-session.ts` | `src/lib/use-account-session.ts` |
| `components/auth/ClerkAuthProvider.tsx` | `src/components/auth/ClerkAuthProvider.tsx` |
| `components/auth/StudentLandingPage.tsx` | `src/components/auth/StudentLandingPage.tsx` |
| `components/settings/AppearanceSettings.tsx` | `src/components/settings/AppearanceSettings.tsx` |
| `ConnectAiPage.tsx` | `src/pages/ConnectAiPage.tsx` |
| `tests/*.test.ts(x)` | `tests/` |

New files that must not already exist (`theme.ts`, `theme-provider.tsx`,
`auth-config.ts`, `use-account-session.ts`, `AppearanceSettings.tsx`) are safe
to add — nothing else needs deleting.

## What changed

**Theme.** Light / dark / follow-system, chosen in Settings → Appearance or
from the header toggle. Eight accents. The choice is stored per browser under
`productivio:theme` and `productivio:accent` and never touches planner data.
`index.html` carries a small inline script that applies the stored theme before
first paint, so a dark-mode reload doesn't flash cream.

**Contrast.** Every text-on-fill pair clears WCAG AA (4.5:1) in both themes.
Accents each carry their own `--accent-l` and `--accent-l-dark`, because blue
and indigo read much darker than teal at the same HSL lightness — a shared
value gave indigo 2.9:1 button text in dark mode.

**Offline auth.** With no Clerk key the app no longer blanks. It runs in guest
mode with an amber banner instead of throwing.

## Verify

```bash
pnpm test        # or: node_modules/.bin/vitest run --config vite.config.ts
pnpm exec tsc --noEmit -p tsconfig.json
pnpm build
```

`tests/theme-contrast.test.ts` parses `index.css` and fails if any pair drops
below 4.5:1, so a future colour edit can't quietly break readability.
