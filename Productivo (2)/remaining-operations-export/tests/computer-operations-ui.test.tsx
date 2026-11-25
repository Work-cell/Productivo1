// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { ComputerPanel } from '../src/components/computer/ComputerPanel';
import { applyProposal, undoOperation, type UndoRecord } from '../src/lib/computer/execution/executor';
import type { PlannerSnapshot } from '../src/lib/computer/commands/find-time';
import type { AddTaskInput } from '../src/lib/computer/commands/add-task';
import type { CalendarEvent } from '../src/lib/planner-types';
import type { ProposedSession, SchedulingEvent, SchedulingPreferences } from '../src/lib/computer/types';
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
      proposal: { id: 'm1', operation: 'REORGANIZE_DAY', createdAt: 0, sessions: [], versions: {}, explanation: '' },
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

  const createTask = (draft: AddTaskInput, sessions: ProposedSession[]) => {
    const taskId = 'created-task';
    if (sessions.length) {
      const outcome = applyProposal({
        proposal: {
          id: 'c1',
          operation: 'ADD_TASK',
          createdAt: 0,
          taskId,
          sessions: sessions.map(session => ({ ...session, taskId })),
          versions: {},
          explanation: '',
        },
        events: events as SchedulingEvent[],
        writer: next => write(next as CalendarEvent[]),
        makeEventId: nextId,
        taskTitle: draft.title,
      });
      if (!outcome.ok) return { ok: false as const, error: outcome.error };
      setLastChange({ record: { operationId: 'c1', addedEventIds: outcome.addedEventIds }, expected: outcome.addedEvents });
    }
    return { ok: true as const, taskId };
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
        onCreateTask={createTask}
        onSavePreferences={savePreferences}
        onUndoLast={undo}
      />
    </>
  );
}

const calendar = () =>
  screen.getAllByTestId('calendar-event').map(node => node.textContent ?? '');

beforeEach(() => {
  window.localStorage.clear();
  window.innerWidth = 1440;
  window.innerHeight = 900;
  counter = 0;
});

afterEach(() => cleanup());

/* ------------------------------ reorganize day ----------------------------- */

describe('Reorganize my day, end to end', () => {
  it('opens from the ready menu entry', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('computer-operation-REORGANIZE_DAY'));
    await waitFor(() => expect(screen.getByTestId('reorganize-day-operation')).not.toBeNull());
  });

  it('finds the overlap and shows a move before writing anything', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('computer-operation-REORGANIZE_DAY'));
    await waitFor(() => expect(screen.getByTestId('button-reorganize-run')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-reorganize-run'));

    await waitFor(() => expect(screen.getByTestId('reorganize-result')).not.toBeNull());
    expect(screen.getByTestId('reorganize-status').textContent).toContain('success');
    expect(screen.getAllByTestId('reorganize-move')).toHaveLength(1);

    // Nothing is written until the student agrees.
    expect(calendar().find(line => line.startsWith('Biology revision'))).toContain('600|660');
  });

  it('moves the session and leaves the lecture exactly where it was', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('computer-operation-REORGANIZE_DAY'));
    await waitFor(() => expect(screen.getByTestId('button-reorganize-run')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-reorganize-run'));
    await waitFor(() => expect(screen.getByTestId('button-reorganize-apply')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-reorganize-apply'));

    await waitFor(() => expect(screen.getByTestId('reorganize-applied')).not.toBeNull());

    const lecture = calendar().find(line => line.startsWith('Lecture'));
    expect(lecture).toBe(`Lecture|${TODAY}|540|660|`);

    const session = calendar().find(line => line.startsWith('Biology revision'));
    expect(session).toBeDefined();
    // Same length, no longer inside the lecture.
    const [, , start, end] = (session as string).split('|');
    expect(Number(end) - Number(start)).toBe(60);
    expect(Number(start) >= 660 || Number(end) <= 540).toBe(true);
  });

  it('can undo the moves to restore the original times', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('computer-operation-REORGANIZE_DAY'));
    await waitFor(() => expect(screen.getByTestId('button-reorganize-run')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-reorganize-run'));
    await waitFor(() => expect(screen.getByTestId('button-reorganize-apply')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-reorganize-apply'));
    await waitFor(() => expect(screen.getByTestId('button-reorganize-undo')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-reorganize-undo'));

    await waitFor(() =>
      expect(calendar().find(line => line.startsWith('Biology revision'))).toContain('600|660'),
    );
  });
});

/* ----------------------------- resolve conflicts --------------------------- */

describe('Resolve conflicts, end to end', () => {
  it('opens and explains a clean calendar without offering anything', async () => {
    const clean: PlannerSnapshot = {
      ...baseSnapshot(),
      events: [{ id: 'lecture', title: 'Lecture', date: TODAY, startMinutes: 540, endMinutes: 660 }],
    };
    render(<Harness snapshot={clean} />);
    fireEvent.click(screen.getByTestId('computer-operation-RESOLVE_CONFLICTS'));
    await waitFor(() => expect(screen.getByTestId('button-resolve-run')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-resolve-run'));

    await waitFor(() => expect(screen.getByTestId('resolve-result')).not.toBeNull());
    expect(screen.getByTestId('resolve-status').textContent).toContain('nothing to do');
    expect(screen.queryByTestId('button-resolve-apply')).toBeNull();
  });

  it('proposes a fix for the overlapping session and applies it', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('computer-operation-RESOLVE_CONFLICTS'));
    await waitFor(() => expect(screen.getByTestId('button-resolve-run')).not.toBeNull());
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
    fireEvent.click(screen.getByTestId('computer-operation-RESOLVE_CONFLICTS'));
    await waitFor(() => expect(screen.getByTestId('button-resolve-run')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-resolve-run'));

    await waitFor(() => expect(screen.getByTestId('resolve-manual')).not.toBeNull());
    expect(screen.getByTestId('resolve-manual').textContent).toContain('no longer exists');
    expect(screen.queryByTestId('button-resolve-apply')).toBeNull();
  });
});

/* --------------------------------- add task -------------------------------- */

describe('Add a new task, end to end', () => {
  it('asks for the duration instead of inventing one', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('computer-operation-ADD_TASK'));
    await waitFor(() => expect(screen.getByTestId('add-task-operation')).not.toBeNull());

    fireEvent.change(screen.getByTestId('input-add-task-title'), { target: { value: 'History essay' } });
    fireEvent.click(screen.getByTestId('button-add-task-check'));

    await waitFor(() => expect(screen.getByTestId('add-task-result')).not.toBeNull());
    expect(screen.getByTestId('add-task-status').textContent).toContain('needs input');
    expect(screen.getByTestId('add-task-missing').textContent).toContain('How long it will take');
    // A missing duration must not silently become a session.
    expect(screen.queryByTestId('button-add-task-apply')).toBeNull();
  });

  it('rejects a deadline in the past with a clear reason', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('computer-operation-ADD_TASK'));
    await waitFor(() => expect(screen.getByTestId('add-task-operation')).not.toBeNull());

    fireEvent.change(screen.getByTestId('input-add-task-title'), { target: { value: 'Late essay' } });
    fireEvent.change(screen.getByTestId('input-add-task-due'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByTestId('input-add-task-duration'), { target: { value: '60' } });
    fireEvent.click(screen.getByTestId('button-add-task-check'));

    await waitFor(() => expect(screen.getByTestId('add-task-result')).not.toBeNull());
    expect(screen.getByTestId('add-task-explanation').textContent).toContain('past');
    expect(screen.queryByTestId('button-add-task-apply')).toBeNull();
  });

  it('creates the task with a checked placement', async () => {
    let written: CalendarEvent[] = [];
    render(<Harness onEvents={events => { written = events; }} />);
    fireEvent.click(screen.getByTestId('computer-operation-ADD_TASK'));
    await waitFor(() => expect(screen.getByTestId('add-task-operation')).not.toBeNull());

    fireEvent.change(screen.getByTestId('input-add-task-title'), { target: { value: 'History essay' } });
    fireEvent.change(screen.getByTestId('input-add-task-due'), { target: { value: '2026-11-26' } });
    fireEvent.change(screen.getByTestId('input-add-task-duration'), { target: { value: '90' } });
    fireEvent.click(screen.getByTestId('button-add-task-check'));

    await waitFor(() => expect(screen.getByTestId('add-task-placement')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-add-task-apply'));
    await waitFor(() => expect(screen.getByTestId('add-task-applied')).not.toBeNull());

    const created = written.filter(event => event.title === 'History essay');
    expect(created).toHaveLength(1);
    expect(created[0].endMinutes - created[0].startMinutes).toBe(90);
    // And it does not land on the lecture.
    const clash = written.some(
      event =>
        event.title === 'History essay' &&
        event.date === TODAY &&
        event.startMinutes < 660 &&
        event.endMinutes > 540,
    );
    expect(clash).toBe(false);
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
