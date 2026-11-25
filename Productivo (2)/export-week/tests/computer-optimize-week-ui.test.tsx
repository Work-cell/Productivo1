// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { ComputerPanel } from '../src/components/computer/ComputerPanel';
import { applyProposal, undoOperation, type UndoRecord } from '../src/lib/computer/execution/executor';
import type { PlannerSnapshot } from '../src/lib/computer/commands/find-time';
import type { PlannedSession } from '../src/lib/computer/engines/optimizer';
import type { CalendarEvent } from '../src/lib/planner-types';
import type { ProposedSession, SchedulingEvent } from '../src/lib/computer/types';

vi.mock('@clerk/react', () => ({
  useUser: () => ({ isLoaded: true, isSignedIn: true, user: null }),
  useClerk: () => ({ signOut: vi.fn() }),
}));

const snapshot: PlannerSnapshot = {
  tasks: [
    { id: 't1', title: 'Biology revision', dueDate: '2026-11-26', priority: 'high', completed: false, durationMinutes: 60 },
    { id: 't2', title: 'History essay', dueDate: '2026-11-27', priority: 'medium', completed: false, durationMinutes: 90 },
  ],
  events: [
    { id: 'lecture', title: 'Lecture', date: '2026-11-24', startMinutes: 540, endMinutes: 660 },
  ],
  preferences: { availableDays: [1, 2, 3, 4, 5], bufferMinutes: 0, earliestStartMinutes: 540, latestEndMinutes: 1200 },
  today: '2026-11-23',
};

let counter = 0;
const nextId = () => `gen-${counter++}`;

function Harness({ onSnapshot }: { onSnapshot?: (events: CalendarEvent[]) => void }) {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [lastChange, setLastChange] = useState<{ record: UndoRecord; expected: SchedulingEvent[] } | null>(null);

  const write = (next: CalendarEvent[]) => {
    setEvents(next);
    onSnapshot?.(next);
  };

  const applyWeek = (sessions: PlannedSession[]) => {
    const titles: Record<string, string> = {};
    for (const session of sessions) titles[session.taskId] = session.title;
    const outcome = applyProposal({
      proposal: { id: 'w1', operation: 'OPTIMIZE_WEEK', createdAt: 0, sessions, versions: {}, explanation: '' },
      events: events as SchedulingEvent[],
      writer: next => write(next as CalendarEvent[]),
      makeEventId: nextId,
      taskTitle: '',
      titleFor: (session: ProposedSession) => titles[session.taskId] ?? 'Study session',
    });
    if (!outcome.ok) return { ok: false as const, error: outcome.error };
    setLastChange({ record: { operationId: 'w1', addedEventIds: outcome.addedEventIds }, expected: outcome.addedEvents });
    return { ok: true as const, addedEventIds: outcome.addedEventIds };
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
        snapshot={snapshot}
        onApplyWeek={applyWeek}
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

afterEach(() => cleanup());

describe('Optimize my week, end to end', () => {
  it('opens from the ready menu entry', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('computer-operation-OPTIMIZE_WEEK'));
    await waitFor(() => expect(screen.getByTestId('optimize-week-operation')).not.toBeNull());
    expect(screen.getByTestId('button-optimize-week-run')).not.toBeNull();
  });

  it('builds a week and shows the per-day breakdown', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('computer-operation-OPTIMIZE_WEEK'));
    await waitFor(() => expect(screen.getByTestId('button-optimize-week-run')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-optimize-week-run'));

    await waitFor(() => expect(screen.getByTestId('optimize-week-result')).not.toBeNull());
    expect(screen.getByTestId('optimize-week-status').textContent).toContain('success');
    const sessions = screen.getAllByTestId('optimize-week-session');
    expect(sessions.length).toBe(2);
  });

  it('writes every session to the calendar with its own task title', async () => {
    let written: CalendarEvent[] = [];
    render(<Harness onSnapshot={events => { written = events; }} />);
    fireEvent.click(screen.getByTestId('computer-operation-OPTIMIZE_WEEK'));
    await waitFor(() => expect(screen.getByTestId('button-optimize-week-run')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-optimize-week-run'));
    await waitFor(() => expect(screen.getByTestId('button-optimize-week-apply')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-optimize-week-apply'));

    await waitFor(() => expect(screen.getByTestId('optimize-week-applied')).not.toBeNull());
    expect(written).toHaveLength(2);
    // Titles come from each session's own task, not one shared label.
    expect(written.map(event => event.title).sort()).toEqual(['Biology revision', 'History essay']);
    expect(written.every(event => Boolean(event.sessionOf))).toBe(true);
  });

  it('never writes a session on top of the existing lecture', async () => {
    let written: CalendarEvent[] = [];
    render(<Harness onSnapshot={events => { written = events; }} />);
    fireEvent.click(screen.getByTestId('computer-operation-OPTIMIZE_WEEK'));
    await waitFor(() => expect(screen.getByTestId('button-optimize-week-run')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-optimize-week-run'));
    await waitFor(() => expect(screen.getByTestId('button-optimize-week-apply')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-optimize-week-apply'));
    await waitFor(() => expect(written).toHaveLength(2));

    for (const event of written) {
      if (event.date !== '2026-11-24') continue;
      const clashes = event.startMinutes < 660 && 540 < event.endMinutes;
      expect(clashes).toBe(false);
    }
  });

  it('undoes the whole week in one step', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('computer-operation-OPTIMIZE_WEEK'));
    await waitFor(() => expect(screen.getByTestId('button-optimize-week-run')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-optimize-week-run'));
    await waitFor(() => expect(screen.getByTestId('button-optimize-week-apply')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-optimize-week-apply'));
    await waitFor(() => expect(screen.getAllByTestId('calendar-event')).toHaveLength(2));

    fireEvent.click(screen.getByTestId('button-optimize-week-undo'));

    await waitFor(() => expect(screen.queryAllByTestId('calendar-event')).toHaveLength(0));
  });

  it('reports a failed save instead of claiming success', async () => {
    render(
      <ComputerPanel
        open
        onRequestOpen={() => undefined}
        onClose={() => undefined}
        snapshot={snapshot}
        onApplyWeek={() => ({ ok: false, error: 'That time is no longer free, so nothing was added.' })}
      />,
    );
    fireEvent.click(screen.getByTestId('computer-operation-OPTIMIZE_WEEK'));
    await waitFor(() => expect(screen.getByTestId('button-optimize-week-run')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-optimize-week-run'));
    await waitFor(() => expect(screen.getByTestId('button-optimize-week-apply')).not.toBeNull());
    fireEvent.click(screen.getByTestId('button-optimize-week-apply'));

    await waitFor(() => expect(screen.getByTestId('optimize-week-apply-error')).not.toBeNull());
    expect(screen.queryByTestId('optimize-week-applied')).toBeNull();
  });
});
