// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { ComputerPanel } from '../src/components/computer/ComputerPanel';
import { applyProposal, undoOperation, type UndoRecord } from '../src/lib/computer/execution/executor';
import type { PlannerSnapshot } from '../src/lib/computer/commands/find-time';
import type { CalendarEvent } from '../src/lib/planner-types';
import type { SchedulingEvent, SchedulingPreferences } from '../src/lib/computer/types';
import { resolvePreferences } from '../src/lib/computer/types';

vi.mock('@clerk/react', () => ({
  useUser: () => ({ isLoaded: true, isSignedIn: true, user: null }),
  useClerk: () => ({ signOut: vi.fn() }),
}));

const TODAY = '2026-11-23';

const baseSnapshot = (): PlannerSnapshot => ({
  tasks: [
    { id: 'a', title: 'Biology revision', dueDate: '2026-11-27', priority: 'high', completed: false, durationMinutes: 60 },
  ],
  events: [
    { id: 'lecture', title: 'Lecture', date: TODAY, startMinutes: 540, endMinutes: 660 },
    // Deliberately overlapping the lecture, which is what these operations fix.
    { id: 's1', title: 'Biology revision', date: TODAY, startMinutes: 600, endMinutes: 660, sessionOf: 'a' },
  ],
  preferences: { availableDays: [1, 2, 3, 4, 5], bufferMinutes: 0, earliestStartMinutes: 540, latestEndMinutes: 1200 },
  today: TODAY,
});

let counter = 0;
const nextId = () => `gen-${counter++}`;

/**
 * Harness that mirrors the real workspace: the panel never writes, it hands a
 * proposal back and the harness persists it through the same executor.
 */
function Harness({
  snapshot = baseSnapshot(),
  onEvents,
  onPreferences,
}: {
  snapshot?: PlannerSnapshot;
  onEvents?: (events: CalendarEvent[]) => void;
  onPreferences?: (preferences: SchedulingPreferences) => void;
}) {
  const [events, setEvents] = useState<CalendarEvent[]>(snapshot.events as CalendarEvent[]);
  const [lastChange, setLastChange] = useState<{ record: UndoRecord; expected: SchedulingEvent[] } | null>(null);
  const [preferences, setPreferences] = useState<SchedulingPreferences>(resolvePreferences(snapshot.preferences));

  const write = (next: CalendarEvent[]) => {
    setEvents(next);
    onEvents?.(next);
  };

  const applyMoves = (moves: Array<{ eventId: string; to: { date: string; startMinutes: number; endMinutes: number } }>) => {
    const outcome = applyProposal({
      proposal: { id: 'm1', operation: 'RESOLVE_CONFLICTS', createdAt: 0, sessions: [], versions: {}, explanation: '' },
      events: events as SchedulingEvent[],
      writer: next => write(next as CalendarEvent[]),
      makeEventId: nextId,
      taskTitle: '',
      moves,
    });
    if (!outcome.ok) return { ok: false as const, error: outcome.error };
    setLastChange({
      record: { operationId: 'm1', addedEventIds: [], previousEvents: outcome.movedFrom },
      expected: outcome.movedTo,
    });
    return { ok: true as const, addedEventIds: [] };
  };

  const savePreferences = (changes: Partial<SchedulingPreferences>) => {
    const next = resolvePreferences({ ...preferences, ...changes });
    setPreferences(next);
    onPreferences?.(next);
    return { ok: true as const, preferences: next };
  };

  const undo = () => {
    if (!lastChange) return { ok: false as const, error: 'Nothing to undo.' };
    const outcome = undoOperation({
      record: lastChange.record,
      events: events as SchedulingEvent[],
      expected: lastChange.expected,
      writer: next => write(next as CalendarEvent[]),
    });
    if (!outcome.ok) return { ok: false as const, error: outcome.error };
    setLastChange(null);
    return { ok: true as const };
  };

  return (
    <>
      <ul data-testid="calendar-events">
        {events.map(event => (
          <li key={event.id} data-testid="calendar-event">
            {event.title}|{event.date}|{event.startMinutes}|{event.endMinutes}|{event.sessionOf ?? ''}
          </li>
        ))}
      </ul>
      <ComputerPanel
        open
        onRequestOpen={() => undefined}
        onClose={() => undefined}
        snapshot={{ ...snapshot, events: events as SchedulingEvent[], preferences }}
        onApplyMoves={applyMoves}
        onSavePreferences={savePreferences}
        onUndoLast={undo}
      />
    </>
  );
}

const calendar = () =>
  screen.getAllByTestId('calendar-event').map(node => node.textContent ?? '');

const openConflictOperation = async () => {
  fireEvent.click(screen.getByTestId('computer-operation-IMPROVE_SCHEDULE'));
  await waitFor(() => expect(screen.getByTestId('button-schedule-fix-conflicts')).not.toBeNull());
  fireEvent.click(screen.getByTestId('button-schedule-fix-conflicts'));
  await waitFor(() => expect(screen.getByTestId('button-resolve-run')).not.toBeNull());
};

beforeEach(() => {
  window.localStorage.clear();
  window.innerWidth = 1440;
  window.innerHeight = 900;
  counter = 0;
});

afterEach(() => cleanup());

/* ----------------------------- resolve conflicts --------------------------- */

describe('Resolve conflicts, end to end', () => {
  it('opens and explains a clean calendar without offering anything', async () => {
    const clean: PlannerSnapshot = {
      ...baseSnapshot(),
      events: [{ id: 'lecture', title: 'Lecture', date: TODAY, startMinutes: 540, endMinutes: 660 }],
    };
    render(<Harness snapshot={clean} />);
    await openConflictOperation();
    fireEvent.click(screen.getByTestId('button-resolve-run'));

    await waitFor(() => expect(screen.getByTestId('resolve-result')).not.toBeNull());
    expect(screen.getByTestId('resolve-status').textContent).toContain('nothing to do');
    expect(screen.queryByTestId('button-resolve-apply')).toBeNull();
  });

  it('proposes a fix for the overlapping session and applies it', async () => {
    render(<Harness />);
    await openConflictOperation();
    fireEvent.click(screen.getByTestId('button-resolve-run'));

    await waitFor(() => expect(screen.getByTestId('resolve-result')).not.toBeNull());
    expect(screen.getByTestId('resolve-status').textContent).toContain('success');
    expect(screen.getAllByTestId('resolve-fix')).toHaveLength(1);

    fireEvent.click(screen.getByTestId('button-resolve-apply'));
    await waitFor(() => expect(screen.getByTestId('resolve-applied')).not.toBeNull());

    // The lecture never moved, and nothing was deleted.
    expect(calendar()).toHaveLength(2);
    expect(calendar().find(line => line.startsWith('Lecture'))).toBe(`Lecture|${TODAY}|540|660|`);
  });

  it('reports a decision it should not make alone', async () => {
    const orphan: PlannerSnapshot = {
      ...baseSnapshot(),
      events: [{ id: 's9', title: 'Ghost', date: TODAY, startMinutes: 600, endMinutes: 660, sessionOf: 'gone' }],
    };
    render(<Harness snapshot={orphan} />);
    await openConflictOperation();
    fireEvent.click(screen.getByTestId('button-resolve-run'));

    await waitFor(() => expect(screen.getByTestId('resolve-manual')).not.toBeNull());
    expect(screen.getByTestId('resolve-manual').textContent).toContain('no longer exists');
    expect(screen.queryByTestId('button-resolve-apply')).toBeNull();
  });
});

/* -------------------------------- preferences ------------------------------ */

describe('Preferences, end to end', () => {
  it('shows the current settings in plain language', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('computer-operation-PREFERENCES'));
    await waitFor(() => expect(screen.getByTestId('preferences-operation')).not.toBeNull());
    expect(screen.getByTestId('preferences-summary').textContent).toContain('9:00 AM');
  });

  it('saves a valid change', async () => {
    let saved: SchedulingPreferences | null = null;
    render(<Harness onPreferences={preferences => { saved = preferences; }} />);
    fireEvent.click(screen.getByTestId('computer-operation-PREFERENCES'));
    await waitFor(() => expect(screen.getByTestId('input-preferences-buffer')).not.toBeNull());

    fireEvent.change(screen.getByTestId('input-preferences-buffer'), { target: { value: '20' } });
    fireEvent.click(screen.getByTestId('button-preferences-save'));

    await waitFor(() => expect(screen.getByTestId('preferences-result')).not.toBeNull());
    expect(screen.getByTestId('preferences-result').textContent).toContain('buffer');
    expect(saved).not.toBeNull();
    expect((saved as unknown as SchedulingPreferences).bufferMinutes).toBe(20);
  });

  it('refuses a working day that ends before it starts, and saves nothing', async () => {
    let saved: SchedulingPreferences | null = null;
    render(<Harness onPreferences={preferences => { saved = preferences; }} />);
    fireEvent.click(screen.getByTestId('computer-operation-PREFERENCES'));
    await waitFor(() => expect(screen.getByTestId('input-preferences-start')).not.toBeNull());

    fireEvent.change(screen.getByTestId('input-preferences-start'), { target: { value: '22:00' } });
    fireEvent.change(screen.getByTestId('input-preferences-end'), { target: { value: '10:00' } });
    fireEvent.click(screen.getByTestId('button-preferences-save'));

    await waitFor(() => expect(screen.getByTestId('preferences-result')).not.toBeNull());
    expect(screen.getByTestId('preferences-result').textContent).toContain('end after it starts');
    // Nothing reached storage.
    expect(saved).toBeNull();
  });

  it('refuses to remove every available day', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('computer-operation-PREFERENCES'));
    await waitFor(() => expect(screen.getByTestId('preferences-days')).not.toBeNull());

    for (const day of [1, 2, 3, 4, 5]) {
      fireEvent.click(screen.getByTestId(`toggle-preferences-day-${day}`));
    }
    fireEvent.click(screen.getByTestId('button-preferences-save'));

    await waitFor(() => expect(screen.getByTestId('preferences-result')).not.toBeNull());
    expect(screen.getByTestId('preferences-result').textContent).toContain('at least one');
  });
});
