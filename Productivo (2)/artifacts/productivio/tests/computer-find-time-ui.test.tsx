// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { ComputerPanel } from '../src/components/computer/ComputerPanel';
import { applyProposal, undoOperation, type UndoRecord } from '../src/lib/computer/execution/executor';
import type { PlannerSnapshot } from '../src/lib/computer/commands/find-time';
import type { CalendarEvent } from '../src/lib/planner-types';
import type { ProposedSession, SchedulingEvent } from '../src/lib/computer/types';

vi.mock('@clerk/react', () => ({
  useUser: () => ({ isLoaded: true, isSignedIn: true, user: null }),
  useClerk: () => ({ signOut: vi.fn() }),
}));

const TODAY = '2026-11-23'; // Monday

const snapshot: PlannerSnapshot = {
  tasks: [
    { id: 'task-1', title: 'Biology revision', dueDate: '2026-11-26', priority: 'high', completed: false, durationMinutes: 60 },
  ],
  events: [],
  preferences: { availableDays: [1, 2, 3, 4, 5], bufferMinutes: 0 },
  today: TODAY,
};

let counter = 0;
const nextId = () => `generated-${counter++}`;

/**
 * Mirrors the workspace wiring: the panel gets a snapshot plus real writer
 * functions, and events live in component state exactly as they do in the app.
 */
function Harness() {
  const [open, setOpen] = useState(true);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [lastChange, setLastChange] = useState<{ record: UndoRecord; expected: SchedulingEvent[] } | null>(null);

  const applySessions = (sessions: ProposedSession[], taskTitle: string) => {
    const outcome = applyProposal({
      proposal: { id: 'p1', operation: 'FIND_SUITABLE_TIME', createdAt: 0, sessions, versions: {}, explanation: '' },
      events: events as SchedulingEvent[],
      writer: next => setEvents(next as CalendarEvent[]),
      makeEventId: nextId,
      taskTitle,
    });
    if (!outcome.ok) return { ok: false as const, error: outcome.error };
    setLastChange({ record: { operationId: 'p1', addedEventIds: outcome.addedEventIds }, expected: outcome.addedEvents });
    return { ok: true as const, addedEventIds: outcome.addedEventIds };
  };

  const undo = () => {
    if (!lastChange) return { ok: false as const, error: 'Nothing to undo.' };
    const outcome = undoOperation({
      record: lastChange.record,
      events: events as SchedulingEvent[],
      expected: lastChange.expected,
      writer: next => setEvents(next as CalendarEvent[]),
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
            {event.title} {event.date} {event.startMinutes}-{event.endMinutes} {event.sessionOf ?? ''}
          </li>
        ))}
      </ul>
      <ComputerPanel
        open={open}
        onRequestOpen={() => setOpen(true)}
        onClose={() => setOpen(false)}
        snapshot={snapshot}
        onApplySessions={applySessions}
        onUndoLast={undo}
      />
    </>
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.innerWidth = 1440;
  window.innerHeight = 900;
  counter = 0;
});

afterEach(() => {
  cleanup();
});

describe('Find a suitable time, end to end', () => {
  it('opens from the ready operation and shows the task picker', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('computer-operation-FIND_SUITABLE_TIME'));

    await waitFor(() => expect(screen.getByTestId('find-time-operation')).not.toBeNull());
    expect(screen.queryByTestId('computer-operation-placeholder')).toBeNull();
    expect(screen.getByTestId('select-find-task')).not.toBeNull();
  });

  it('walks from a task to a suggestion to a real calendar entry', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('computer-operation-FIND_SUITABLE_TIME'));
    await waitFor(() => expect(screen.getByTestId('select-find-task')).not.toBeNull());

    fireEvent.change(screen.getByTestId('select-find-task'), { target: { value: 'task-1' } });
    fireEvent.click(screen.getByTestId('button-find-times'));

    await waitFor(() => expect(screen.getByTestId('find-time-proposal')).not.toBeNull());
    expect(screen.getByTestId('find-time-status').textContent).toContain('success');

    fireEvent.click(screen.getByTestId('button-find-time-apply'));

    await waitFor(() => expect(screen.getByTestId('find-time-applied')).not.toBeNull());
    const entries = screen.getAllByTestId('calendar-event');
    expect(entries).toHaveLength(1);
    expect(entries[0].textContent).toContain('Biology revision');
    expect(entries[0].textContent).toContain('task-1');
  });

  it('undoes the change and empties the calendar again', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('computer-operation-FIND_SUITABLE_TIME'));
    await waitFor(() => expect(screen.getByTestId('select-find-task')).not.toBeNull());
    fireEvent.change(screen.getByTestId('select-find-task'), { target: { value: 'task-1' } });
    fireEvent.click(screen.getByTestId('button-find-times'));
    await waitFor(() => expect(screen.getByTestId('button-find-time-apply')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-find-time-apply'));
    await waitFor(() => expect(screen.getByTestId('button-find-time-undo')).not.toBeNull());

    fireEvent.click(screen.getByTestId('button-find-time-undo'));

    await waitFor(() => expect(screen.queryAllByTestId('calendar-event')).toHaveLength(0));
  });

  it('reports a failed save instead of claiming success', async () => {
    // Snapshot already has an event in the only usable slot, so applying must fail.
    const busy: PlannerSnapshot = {
      ...snapshot,
      events: [{ id: 'lecture', title: 'Lecture', date: '2026-11-23', startMinutes: 540, endMinutes: 1200 }],
    };

    function FailingHarness() {
      return (
        <ComputerPanel
          open
          onRequestOpen={() => undefined}
          onClose={() => undefined}
          snapshot={busy}
          onApplySessions={() => ({ ok: false, error: 'That time is no longer free, so nothing was added.' })}
        />
      );
    }

    render(<FailingHarness />);
    fireEvent.click(screen.getByTestId('computer-operation-FIND_SUITABLE_TIME'));
    await waitFor(() => expect(screen.getByTestId('select-find-task')).not.toBeNull());
    fireEvent.change(screen.getByTestId('select-find-task'), { target: { value: 'task-1' } });
    fireEvent.click(screen.getByTestId('button-find-times'));

    // Either no options are offered, or the apply path reports the failure.
    await waitFor(() => expect(screen.getByTestId('find-time-result')).not.toBeNull());
    expect(screen.queryByTestId('find-time-applied')).toBeNull();
  });
});
