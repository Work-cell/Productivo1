# Productivio UI audit — changed files

Paste each file over the same path in your VS Code copy.

| File here | Goes to |
| --- | --- |
| `App.tsx` | `artifacts/productivio/src/App.tsx` |
| `index.html` | `artifacts/productivio/index.html` |
| `AddTaskOperation.tsx` | `artifacts/productivio/src/components/computer/AddTaskOperation.tsx` |
| `tests/ui-audit.test.tsx` | `artifacts/productivio/tests/ui-audit.test.tsx` (new file) |
| `tests/planner-preferences.test.tsx` | `artifacts/productivio/tests/planner-preferences.test.tsx` |

## What changed

1. **Calendar grid expands past 09:00–20:00.** `calendarStart` / `calendarEnd` / `hours`
   are derived from the events actually on screen that week, so an early or late
   session is no longer drawn outside the grid where it was invisible.
2. **Overlapping events no longer hide each other.** A new `layoutDay()` helper packs
   events into lanes; simultaneous events now split the column instead of stacking in
   the identical box.
3. **Event form accepts any time of day.** Inputs were capped at `09:00–18:59` /
   `09:01–19:00`; they now allow `00:00–23:58` and `00:01–23:59`.
4. **Event form reports problems instead of failing silently.** An end before the
   start, a missing name, or a missing date now shows a `role="alert"` message and
   keeps the form open.
5. **Add-task "Edit details" returns to the filled form** instead of wiping it, and
   the apply button is disabled after a successful add so a double click cannot
   create the task twice.
6. **Modals are real dialogs.** `role="dialog"`, `aria-modal`, an `aria-labelledby`
   title, a Tab focus trap, body scroll lock, focus restore on close, and a labelled
   close button.
7. **Controls have accessible names.** Settings toggles are now `role="switch"` with
   `aria-checked` and `aria-label`; the workspace search field is labelled; task
   edit/delete buttons are labelled and revealed on `focus-within`; mobile nav
   open/close buttons are labelled, with `aria-expanded` on the opener.
8. **Toasts are announced** via `role="status"` + `aria-live="polite"`.
9. **The `q` shortcut no longer opens a task dialog behind the Computer panel**
   (it would have been invisible but still blocking).
10. **Pinch zoom restored** by removing `maximum-scale=1` from the viewport meta.

## Verification

- `tests/ui-audit.test.tsx` — 19 regression tests, one per fix above.
- `tests/planner-preferences.test.tsx` — asserts `aria-checked` instead of the old
  `aria-pressed`.
- Full suite: 341 tests across 18 files pass; typecheck clean; production build
  succeeds.

Note: these were verified by rendering the real `App` in jsdom with Clerk mocked.
The app needs a live Clerk key, so it could not be clicked through in a browser.
