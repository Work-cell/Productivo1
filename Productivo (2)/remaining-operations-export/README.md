# Productivio Computer — remaining four operations

Paste these over the same paths in your project. Folders marked (new) contain
files that did not exist before; the rest replace files from earlier steps.

## New files

    src/lib/computer/commands/reorganize-day.ts      (new)
    src/lib/computer/commands/resolve-conflicts.ts   (new)
    src/lib/computer/commands/add-task.ts            (new)
    src/lib/computer/commands/preferences.ts         (new)

    src/components/computer/ReorganizeDayOperation.tsx  (new)
    src/components/computer/ResolveConflictsOperation.tsx (new)
    src/components/computer/AddTaskOperation.tsx        (new)
    src/components/computer/PreferencesOperation.tsx    (new)

    tests/computer-operations.test.ts        (new — 42 tests, the four controllers)
    tests/computer-operations-ui.test.tsx    (new — 14 tests, the four screens)

## Changed files

    src/lib/computer/operations.ts        all six operations now `available: true`
    src/lib/computer/execution/executor.ts  moves, movedFrom/movedTo, createdTaskIds
    src/lib/computer/engines/validator.ts   replacedEventIds; no double-counting
    src/components/computer/ComputerPanel.tsx  routes the four new screens
    src/App.tsx                             three new bridge handlers
    tests/computer-panel-geometry.test.ts    expects all six ready
    tests/computer-panel.test.tsx            updated for the new menu behaviour

## What each operation does

**Reorganize my day** — picks one day, finds sessions that overlap your
commitments, and moves only those. Fixed events (lectures, appointments) never
move, a session keeps its length, and everything stays on the same day. A
session with nowhere to go is reported with a suggestion, not deleted or shrunk.

**Resolve conflicts** — scans the whole calendar and proposes one move per hard
conflict, nearest free slot first. Anything it should not decide alone (two
fixed events on top of each other, a session for a deleted or completed task) is
listed as needing your decision.

**Add a new task** — title, deadline, duration, priority, optional earliest start
and splitting. The duration box starts empty on purpose: the Computer will not
guess how long your work takes. Checking the draft then runs the same "find a
suitable time" rules as the existing operation, so a new task is placed by the
same rules as an old one.

**Preferences** — working hours, available days, session lengths, buffer, daily
cap, splitting, preferred time of day and mode. A bad value is rejected with the
reason and nothing is saved, rather than being quietly clamped to something else.

## Rules preserved

- Nothing is written until you press the apply button; the preview always comes
  first.
- Undo is offered after every write, and refuses if you have since edited the
  affected sessions.
- Reorganise and conflict resolution write **moves only** — no deletion, no
  shortening, no moving a fixed commitment.
- Add-task writes the task and its sessions together, or neither.

## Verification

    322 tests / 17 files passing
    typecheck clean (apart from the pre-existing api-client-react build errors)
    production build succeeds

No browser check was possible for this project, so the scheduling logic and
panel behaviour are covered by the tests above rather than by a live run.
