// @vitest-environment jsdom

/**
 * Phase 2 regressions: scheduling data must survive a reload, and the existing
 * task/event relationship must keep behaving for planners that have no sessions.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';

vi.mock('@clerk/react', () => ({
  useUser: () => ({
    isLoaded: true,
    isSignedIn: true,
    user: {
      id: 'student-test',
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

const storagePrefix = 'productivio:student:student-test:';
const save = (key: string, value: unknown) =>
  window.localStorage.setItem(`${storagePrefix}${key}`, JSON.stringify(value));
const load = <T,>(key: string): T | null => {
  const raw = window.localStorage.getItem(`${storagePrefix}${key}`);
  return raw ? (JSON.parse(raw) as T) : null;
};

const task = (overrides: Record<string, unknown> = {}) => ({
  id: 'task-1',
  title: 'Biology revision',
  dueDate: '2099-05-01',
  category: 'Biology',
  priority: 'high',
  completed: false,
  ...overrides,
});

const event = (overrides: Record<string, unknown> = {}) => ({
  id: 'event-1',
  title: 'Biology revision',
  date: '2099-05-01',
  day: 1,
  startMinutes: 600,
  endMinutes: 660,
  color: 'teal',
  ...overrides,
});

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('scheduling data persists across reloads', () => {
  it('keeps optional task scheduling fields in storage after a change', async () => {
    save('focus-mode', true);
    save('dense-layout', false);
    save('week-start', 'monday');
    save('tasks', [
      task({
        durationMinutes: 180,
        remainingMinutes: 120,
        earliestStart: '2099-04-01',
        preferredTimeOfDay: 'morning',
        splittable: true,
        minSessionMinutes: 45,
      }),
    ]);
    save('events', []);
    save('projects', []);

    render(<App />);

    // Wiring the workspace through a real interaction forces a persistence pass.
    fireEvent.click(screen.getByTestId('button-toggle-task-task-1'));
    await waitFor(() => expect(load<Array<Record<string, unknown>>>('tasks')?.[0].completed).toBe(true));

    const [stored] = load<Array<Record<string, unknown>>>('tasks')!;
    expect(stored).toMatchObject({
      durationMinutes: 180,
      remainingMinutes: 120,
      earliestStart: '2099-04-01',
      preferredTimeOfDay: 'morning',
      splittable: true,
      minSessionMinutes: 45,
    });
  });

  it('keeps sessionOf and movable on events', async () => {
    save('focus-mode', true);
    save('dense-layout', false);
    save('week-start', 'monday');
    save('tasks', [task()]);
    save('events', [event({ sessionOf: 'task-1', movable: true, date: '2099-05-02' })]);
    save('projects', []);

    render(<App />);

    fireEvent.click(screen.getByTestId('button-toggle-task-task-1'));
    await waitFor(() => expect(load<Array<Record<string, unknown>>>('tasks')?.[0].completed).toBe(true));

    const [stored] = load<Array<Record<string, unknown>>>('events')!;
    expect(stored.sessionOf).toBe('task-1');
    expect(stored.movable).toBe(true);
    // The session keeps its own date instead of being pulled onto the due date.
    expect(stored.date).toBe('2099-05-02');
  });

  it('persists Computer preferences separately from the core three', async () => {
    save('focus-mode', true);
    save('dense-layout', false);
    save('week-start', 'monday');
    save('tasks', [task()]);
    save('events', []);
    save('projects', []);
    save('computer-preferences', {
      earliestStartMinutes: 540,
      latestEndMinutes: 1260,
      bufferMinutes: 15,
      allowSplitting: true,
      schedulingMode: 'deadline',
      availableDays: [1, 2, 3, 4, 5],
    });

    render(<App />);

    fireEvent.click(screen.getByTestId('button-toggle-task-task-1'));
    await waitFor(() => expect(load<Array<Record<string, unknown>>>('tasks')?.[0].completed).toBe(true));

    const preferences = load<Record<string, unknown>>('computer-preferences')!;
    expect(preferences).toMatchObject({
      earliestStartMinutes: 540,
      latestEndMinutes: 1260,
      bufferMinutes: 15,
      allowSplitting: true,
      schedulingMode: 'deadline',
      availableDays: [1, 2, 3, 4, 5],
    });
    // Core preferences stay in their own keys, unchanged.
    expect(load('focus-mode')).toBe(true);
    expect(load('week-start')).toBe('monday');
  });

  it('does not invent defaults for an older planner with no scheduling data', async () => {
    save('focus-mode', true);
    save('dense-layout', false);
    save('week-start', 'monday');
    save('tasks', [task()]);
    save('events', []);
    save('projects', []);

    render(<App />);

    fireEvent.click(screen.getByTestId('button-toggle-task-task-1'));
    await waitFor(() => expect(load<Array<Record<string, unknown>>>('tasks')?.[0].completed).toBe(true));

    const [stored] = load<Array<Record<string, unknown>>>('tasks')!;
    expect(stored.durationMinutes).toBeUndefined();
    expect(stored.splittable).toBeUndefined();
    expect(load<Record<string, unknown>>('computer-preferences')).toEqual({});
  });
});

describe('existing task and event linkage still works', () => {
  it('removing a task removes its own linked event', async () => {
    save('focus-mode', true);
    save('dense-layout', false);
    save('week-start', 'monday');
    save('tasks', [task({ calendarEventId: 'event-1' })]);
    save('events', [event({ taskId: 'task-1' })]);
    save('projects', []);

    render(<App />);

    fireEvent.click(screen.getByTestId('link-nav-tasks'));
    fireEvent.click(screen.getByTestId('button-delete-task-task-1'));

    await waitFor(() => expect(load<Array<Record<string, unknown>>>('tasks')).toEqual([]));
    expect(load<Array<Record<string, unknown>>>('events')).toEqual([]);
  });

  it('removing a task also removes sessions scheduled for it', async () => {
    save('focus-mode', true);
    save('dense-layout', false);
    save('week-start', 'monday');
    save('tasks', [task()]);
    save('events', [
      event({ id: 'session-1', sessionOf: 'task-1', date: '2099-05-02' }),
      event({ id: 'session-2', sessionOf: 'task-1', date: '2099-05-03' }),
      event({ id: 'lecture', title: 'Statistics lecture', taskId: undefined, date: '2099-05-04' }),
    ]);
    save('projects', []);

    render(<App />);

    fireEvent.click(screen.getByTestId('link-nav-tasks'));
    fireEvent.click(screen.getByTestId('button-delete-task-task-1'));

    await waitFor(() => expect(load<Array<Record<string, unknown>>>('events')).not.toBeNull());
    const remaining = load<Array<Record<string, unknown>>>('events')!;
    expect(remaining.map(item => item.id)).toEqual(['lecture']);
  });

  it('removing a session leaves the owning task in place', async () => {
    // The calendar only draws the visible week, so the session has to sit in it.
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const weekday = today.getDay() === 0 ? 7 : today.getDay();

    save('focus-mode', true);
    save('dense-layout', false);
    save('week-start', 'monday');
    save('tasks', [task({ dueDate: todayKey })]);
    save('events', [event({ id: 'session-1', sessionOf: 'task-1', date: todayKey, day: weekday })]);
    save('projects', []);

    render(<App />);

    fireEvent.click(screen.getByTestId('link-nav-calendar'));
    fireEvent.click(screen.getByTestId('button-remove-calendar-event-session-1'));

    await waitFor(() => expect(load<Array<Record<string, unknown>>>('events')).toEqual([]));
    // The task survives: only the scheduled time is gone.
    expect(load<Array<Record<string, unknown>>>('tasks')?.[0].id).toBe('task-1');
  });
});
