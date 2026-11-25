# Clerk offline fallback — changed files

Paste each file over the same path in your VS Code copy.

| File here | Goes to |
| --- | --- |
| `App.tsx` | `artifacts/productivio/src/App.tsx` |
| `vite.config.ts` | `artifacts/productivio/vite.config.ts` |
| `lib/auth-config.ts` | `artifacts/productivio/src/lib/auth-config.ts` (new) |
| `lib/use-account-session.ts` | `artifacts/productivio/src/lib/use-account-session.ts` (new) |
| `components/auth/ClerkAuthProvider.tsx` | `artifacts/productivio/src/components/auth/ClerkAuthProvider.tsx` |
| `components/auth/StudentLandingPage.tsx` | `artifacts/productivio/src/components/auth/StudentLandingPage.tsx` |
| `ConnectAiPage.tsx` | `artifacts/productivio/src/pages/ConnectAiPage.tsx` |
| `tests/auth-offline-fallback.test.tsx` | `artifacts/productivio/tests/auth-offline-fallback.test.tsx` (new) |

**Important:** these files replace the whole file, so paste them *after* the
UI-audit files from `ui-audit-export/`. `App.tsx` here already contains every
UI-audit fix, so you only need this folder's copy.

## What changed

**Before:** with no `VITE_CLERK_PUBLISHABLE_KEY`, the app threw during import and
rendered a blank white page. Nothing on screen said what was wrong.

**Now:** the key is checked once, in `lib/auth-config.ts`:

1. **A missing or malformed key no longer throws.** The app opens in guest mode.
2. **A amber banner explains why.** It says accounts are unavailable and that
   work is saved in this browser only. `role="status"` so screen readers hear it.
3. **No dead-end links.** The landing page hides "Sign in" / "Create account"
   and shows a "Start planning" button instead. `/sign-in` and `/sign-up` render
   an explanation page rather than a Clerk widget with no provider.
4. **`useAccountSession` replaces direct `useUser`/`useClerk` calls.** It reports
   "loaded, signed out" when Clerk is absent, so no component throws. Which hook
   it uses is decided once at module load, so hook order never changes.
5. **Bad keys are caught early.** A key pasted without the `VITE_` prefix arrives
   as `undefined`; a `sk_…` secret key, an obvious placeholder, or whitespace is
   also treated as missing instead of being handed to Clerk to fail obscurely.

When a valid key is present, behaviour is exactly as before.

## About the test config

`vite.config.ts` gained a `test.env` block that supplies a dummy well-formed key,
so the existing suite keeps exercising the signed-in path. The offline tests
stub it back to empty. If you have no test block yet, this is additive.

## Verification

- `tests/auth-offline-fallback.test.tsx` — 8 tests. The Clerk mocks throw if
  anything touches them, which proves the fallback never calls into Clerk. One
  test adds a task as a guest and checks it persists.
- Full suite: 349 tests across 19 files pass; typecheck clean.
- `vite build` succeeds **with and without** a key, and the old
  `Missing VITE_CLERK_PUBLISHABLE_KEY` throw no longer appears in the bundle.

## Your .env

Only the frontend reads `.env` from `artifacts/productivio/`. The variable must be:

```
VITE_CLERK_PUBLISHABLE_KEY=pk_test_…
```

The API server reads a *different* name (`CLERK_PUBLISHABLE_KEY`, plus
`CLERK_SECRET_KEY` for the proxy) from its own folder, the repo root, or its
parent. A plain `CLERK_PUBLISHABLE_KEY` will not reach the frontend.
