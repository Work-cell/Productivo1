/**
 * Round-trip tests for the shared planner document shape.
 *
 * These guard the failure that motivated the schema extension: the server used
 * to rebuild every task and event from a fixed whitelist, so any scheduling
 * field was dropped on save. A field that silently disappears is far worse than
 * one that is rejected, because the browser keeps its own copy and hides the
 * loss until another device or the MCP assistant adopts the server version.
 */
import { describe, expect, it } from 'vitest';
import {
  PlannerValidationError,
  validatePlanner,
  withDerivedProgress,
  type PlannerDocument,
} from '../../api-server/src/lib/planner-schema';

const basePreferences = { focusMode: true, weekStart: 'monday' as const, compactRows: false };

const task = (overrides: Record<string, unknown> = {}) => ({
  id: 'task-1',
  title: 'Biology revision',
  dueDate: '2026-12-01',
  category: 'Biology',
  priority: 'high',
  completed: false,
  ...overrides,
});

const event = (overrides: Record<string, unknown> = {}) => ({
  id: 'event-1',
  title: 'Biology revision',
  date: '2026-11-25',
  day: 3,
  startMinutes: 600,
  endMinutes: 660,
  color: 'teal',
  ...overrides,
});

const planner = (overrides: Partial<Record<string, unknown>> = {}): unknown => ({
  tasks: [],
  events: [],
  projects: [],
  preferences: basePreferences,
  ...overrides,
});

describe('scheduling fields survive the server round trip', () => {
  it('keeps every optional task field exactly as supplied', () => {
    const document: PlannerDocument = validatePlanner(
      planner({
        tasks: [
          task({
            durationMinutes: 180,
            remainingMinutes: 120,
            earliestStart: '2026-11-24',
            preferredTimeOfDay: 'morning',
            splittable: true,
            minSessionMinutes: 45,
            parentTaskId: 'parent-task',
            reminderAt: '2026-12-01T10:30:00.000Z',
          }),
          task({ id: 'parent-task' }),
        ],
      }),
    );

    expect(document.tasks[0]).toMatchObject({
      durationMinutes: 180,
      remainingMinutes: 120,
      earliestStart: '2026-11-24',
      preferredTimeOfDay: 'morning',
      splittable: true,
      minSessionMinutes: 45,
    });
    expect(document.tasks[0].parentTaskId).toBe('parent-task');
    expect(document.tasks[0].reminderAt).toBe('2026-12-01T10:30:00.000Z');
  });

  it('keeps sessionOf and movable on events', () => {
    const document = validatePlanner(
      planner({
        tasks: [task({ completed: false })],
        events: [event({ sessionOf: 'task-1', movable: true })],
      }),
    );

    expect(document.events[0].sessionOf).toBe('task-1');
    expect(document.events[0].movable).toBe(true);
  });

  it('keeps Computer preferences and does not disturb the core three', () => {
    const document = validatePlanner(
      planner({
        preferences: {
          ...basePreferences,
          availableDays: [5, 1, 3, 1],
          earliestStartMinutes: 540,
          latestEndMinutes: 1260,
          minSessionMinutes: 30,
          maxSessionMinutes: 120,
          bufferMinutes: 15,
          maxDailyMinutes: 300,
          allowSplitting: true,
          preferredTimeOfDay: 'afternoon',
          schedulingMode: 'deadline',
        },
      }),
    );

    expect(document.preferences).toMatchObject({
      focusMode: true,
      weekStart: 'monday',
      compactRows: false,
      earliestStartMinutes: 540,
      latestEndMinutes: 1260,
      minSessionMinutes: 30,
      maxSessionMinutes: 120,
      bufferMinutes: 15,
      maxDailyMinutes: 300,
      allowSplitting: true,
      preferredTimeOfDay: 'afternoon',
      schedulingMode: 'deadline',
    });
    // Days are de-duplicated and ordered so the shape is stable.
    expect(document.preferences.availableDays).toEqual([1, 3, 5]);
  });

  it('is idempotent: validating twice changes nothing', () => {
    const once = validatePlanner(
      planner({
        tasks: [task({ durationMinutes: 90, splittable: false })],
        events: [event({ sessionOf: 'task-1' })],
      }),
    );
    const twice = validatePlanner(once);
    expect(twice).toEqual(once);
  });

  it('survives withDerivedProgress, which rewrites projects', () => {
    const document = validatePlanner(
      planner({
        tasks: [task({ durationMinutes: 60, projectId: 'project-1' })],
        projects: [{ id: 'project-1', name: 'Term', description: '', progress: 0, status: 'on-track' }],
      }),
    );
    const derived = withDerivedProgress(document);
    expect(derived.tasks[0].durationMinutes).toBe(60);
  });
});

describe('backward compatibility', () => {
  it('accepts a planner written before scheduling fields existed', () => {
    const document = validatePlanner(planner({ tasks: [task()], events: [event()] }));
    expect(document.tasks[0].durationMinutes).toBeUndefined();
    expect(document.events[0].sessionOf).toBeUndefined();
    expect(document.preferences.schedulingMode).toBeUndefined();
  });

  it('treats an explicit null as absent rather than failing', () => {
    const document = validatePlanner(
      planner({ tasks: [task({ durationMinutes: null, earliestStart: null, splittable: null })] }),
    );
    expect(document.tasks[0].durationMinutes).toBeUndefined();
    expect(document.tasks[0].earliestStart).toBeUndefined();
    expect(document.tasks[0].splittable).toBeUndefined();
  });

  it('keeps existing task-to-event links working', () => {
    const document = validatePlanner(
      planner({
        tasks: [task({ calendarEventId: 'event-1' })],
        events: [event({ taskId: 'task-1' })],
      }),
    );
    expect(document.tasks[0].calendarEventId).toBe('event-1');
    expect(document.events[0].taskId).toBe('task-1');
    expect(document.events[0].sessionOf).toBeUndefined();
  });
});

describe('rejects scheduling data that cannot be trusted', () => {
  it('rejects remaining work greater than the total duration', () => {
    expect(() =>
      validatePlanner(planner({ tasks: [task({ durationMinutes: 60, remainingMinutes: 90 })] })),
    ).toThrow(PlannerValidationError);
  });

  it('rejects a negative or zero duration', () => {
    expect(() => validatePlanner(planner({ tasks: [task({ durationMinutes: 0 })] }))).toThrow(PlannerValidationError);
    expect(() => validatePlanner(planner({ tasks: [task({ durationMinutes: -30 })] }))).toThrow(PlannerValidationError);
  });

  it('rejects a non-whole duration', () => {
    expect(() => validatePlanner(planner({ tasks: [task({ durationMinutes: 30.5 })] }))).toThrow(PlannerValidationError);
  });

  it('rejects an earliest start after the due date', () => {
    expect(() =>
      validatePlanner(planner({ tasks: [task({ dueDate: '2026-11-20', earliestStart: '2026-11-25' })] })),
    ).toThrow(PlannerValidationError);
  });

  it('rejects an unknown preferred time of day or scheduling mode', () => {
    expect(() => validatePlanner(planner({ tasks: [task({ preferredTimeOfDay: 'midnight' })] }))).toThrow(PlannerValidationError);
    expect(() => validatePlanner(planner({ preferences: { ...basePreferences, schedulingMode: 'fastest' } }))).toThrow(PlannerValidationError);
  });

  it('rejects a session pointing at a task that does not exist', () => {
    expect(() =>
      validatePlanner(planner({ events: [event({ sessionOf: 'ghost-task' })] })),
    ).toThrow(PlannerValidationError);
  });

  it('rejects a subtask whose parent does not exist', () => {
    expect(() => validatePlanner(planner({ tasks: [task({ parentTaskId: 'ghost-task' })] })))
      .toThrow(PlannerValidationError);
  });

  it('rejects an invalid reminder timestamp', () => {
    expect(() => validatePlanner(planner({ tasks: [task({ reminderAt: 'next Tuesday' })] })))
      .toThrow(PlannerValidationError);
  });

  it('rejects a session for a completed task', () => {
    expect(() =>
      validatePlanner(planner({ tasks: [task({ completed: true })], events: [event({ sessionOf: 'task-1' })] })),
    ).toThrow(PlannerValidationError);
  });

  it('rejects a latest end time that is not after the earliest start', () => {
    expect(() =>
      validatePlanner(planner({ preferences: { ...basePreferences, earliestStartMinutes: 900, latestEndMinutes: 600 } })),
    ).toThrow(PlannerValidationError);
  });

  it('rejects an available day outside 1-7', () => {
    expect(() => validatePlanner(planner({ preferences: { ...basePreferences, availableDays: [0] } }))).toThrow(PlannerValidationError);
  });
});
