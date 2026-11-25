import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PREFERENCES,
  type SchedulingEvent,
  type SchedulingPreferences,
  type SchedulingTask,
} from '../src/lib/computer/types';
import { reorganizeDay, validateReorganizeRequest } from '../src/lib/computer/commands/reorganize-day';
import {
  findEarliestFreeSlot,
  resolveConflicts,
} from '../src/lib/computer/commands/resolve-conflicts';
import { addTask, blankDraft, validateAddTaskRequest, validateDraft } from '../src/lib/computer/commands/add-task';
import { summarize, updatePreferences, validatePreferencesRequest } from '../src/lib/computer/commands/preferences';
import type { PlannerSnapshot } from '../src/lib/computer/commands/find-time';

const TODAY = '2026-11-23'; // Monday
const PREF: SchedulingPreferences = { ...DEFAULT_PREFERENCES, availableDays: [1, 2, 3, 4, 5], bufferMinutes: 0 };

const task = (overrides: Partial<SchedulingTask> & { id: string }): SchedulingTask => ({
  title: overrides.id,
  dueDate: '2026-11-27',
  priority: 'medium',
  completed: false,
  durationMinutes: 60,
  ...overrides,
});

const event = (overrides: Partial<SchedulingEvent> & { id: string }): SchedulingEvent => ({
  title: overrides.id,
  date: '2026-11-23',
  startMinutes: 600,
  endMinutes: 660,
  ...overrides,
});

const snapshot = (
  tasks: SchedulingTask[],
  events: SchedulingEvent[] = [],
  preferences: Partial<SchedulingPreferences> = PREF,
): PlannerSnapshot => ({ tasks, events, preferences, today: TODAY });

/* ------------------------------ reorganize day ----------------------------- */

describe('reorganize my day', () => {
  it('says there is nothing to do on a clean day', () => {
    const result = reorganizeDay(
      { operation: 'REORGANIZE_DAY', date: TODAY },
      snapshot([task({ id: 'a' })], [event({ id: 's1', sessionOf: 'a', startMinutes: 600, endMinutes: 660 })]),
    );
    expect(result.status).toBe('nothing-to-do');
    expect(result.canApply).toBe(false);
    expect(result.explanation).toContain('already in order');
  });

  it('says there is nothing to do when the day has no sessions', () => {
    const result = reorganizeDay({ operation: 'REORGANIZE_DAY', date: TODAY }, snapshot([task({ id: 'a' })]));
    expect(result.status).toBe('nothing-to-do');
  });

  it('never moves a fixed commitment', () => {
    const lecture = event({ id: 'lecture', title: 'Lecture', startMinutes: 540, endMinutes: 660 });
    const clash = event({ id: 's1', sessionOf: 'a', startMinutes: 600, endMinutes: 660 });
    const result = reorganizeDay(
      { operation: 'REORGANIZE_DAY', date: TODAY },
      snapshot([task({ id: 'a' })], [lecture, clash]),
    );
    expect(result.status).toBe('success');
    expect(result.moves.map(move => move.eventId)).toEqual(['s1']);
    expect(result.moves.some(move => move.eventId === 'lecture')).toBe(false);
  });

  it('moves a session off a lecture and keeps its length', () => {
    const lecture = event({ id: 'lecture', title: 'Lecture', startMinutes: 540, endMinutes: 660 });
    const clash = event({ id: 's1', sessionOf: 'a', startMinutes: 600, endMinutes: 720 });
    const result = reorganizeDay(
      { operation: 'REORGANIZE_DAY', date: TODAY },
      snapshot([task({ id: 'a', durationMinutes: 120 })], [lecture, clash]),
    );
    expect(result.status).toBe('success');
    const move = result.moves[0];
    expect(move.to.startMinutes - move.from.startMinutes).toBeDefined();
    expect(move.to.endMinutes - move.to.startMinutes).toBe(120);
    expect(move.to.startMinutes).toBeGreaterThanOrEqual(660);
  });

  it('separates two sessions that overlap each other', () => {
    const first = event({ id: 's1', sessionOf: 'a', startMinutes: 600, endMinutes: 660 });
    const second = event({ id: 's2', sessionOf: 'b', startMinutes: 630, endMinutes: 690 });
    const result = reorganizeDay(
      { operation: 'REORGANIZE_DAY', date: TODAY },
      snapshot([task({ id: 'a' }), task({ id: 'b' })], [first, second]),
    );
    expect(result.status).toBe('success');
    expect(result.moves).toHaveLength(1);

    // The resulting times must not overlap.
    const moved = result.moves[0];
    const fixedOne = result.moves[0].eventId === 's1' ? null : first;
    const kept = fixedOne ?? second;
    expect(moved.to.startMinutes < kept.endMinutes && kept.startMinutes < moved.to.endMinutes).toBe(false);
  });

  it('keeps sessions on the same day', () => {
    const first = event({ id: 's1', sessionOf: 'a', startMinutes: 600, endMinutes: 660 });
    const second = event({ id: 's2', sessionOf: 'b', startMinutes: 630, endMinutes: 690 });
    const result = reorganizeDay(
      { operation: 'REORGANIZE_DAY', date: TODAY },
      snapshot([task({ id: 'a' }), task({ id: 'b' })], [first, second]),
    );
    expect(result.moves.every(move => move.to.date === TODAY)).toBe(true);
  });

  it('reports a session that has nowhere to go instead of deleting it', () => {
    const lecture = event({ id: 'lecture', title: 'Lecture', startMinutes: 540, endMinutes: 1200 });
    const clash = event({ id: 's1', sessionOf: 'a', startMinutes: 600, endMinutes: 900 });
    const result = reorganizeDay(
      { operation: 'REORGANIZE_DAY', date: TODAY },
      snapshot([task({ id: 'a', durationMinutes: 300 })], [lecture, clash]),
    );
    expect(result.unscheduled).toHaveLength(1);
    expect(result.unscheduled[0].suggestion).toBeTruthy();
  });

  it('refuses to work on a day marked unavailable', () => {
    const saturday = '2026-11-28';
    const result = reorganizeDay(
      { operation: 'REORGANIZE_DAY', date: saturday },
      snapshot([task({ id: 'a' })], [event({ id: 's1', sessionOf: 'a', date: saturday })]),
    );
    expect(result.status).toBe('nothing-to-do');
    expect(result.explanation).toContain('day off');
  });

  it('rejects a nonsense date', () => {
    const result = reorganizeDay({ operation: 'REORGANIZE_DAY', date: '2026-02-31' }, snapshot([]));
    expect(result.status).toBe('failed');
  });

  it('validates requests', () => {
    expect(validateReorganizeRequest({ operation: 'REORGANIZE_DAY' }).ok).toBe(true);
    expect(validateReorganizeRequest({ operation: 'REORGANIZE_DAY', date: '2026-13-01' }).ok).toBe(false);
    expect(validateReorganizeRequest({ operation: 'ADD_TASK' }).ok).toBe(false);
  });
});

/* ------------------------------ resolve conflicts -------------------------- */

describe('resolve conflicts', () => {
  it('reports a clean calendar as needing nothing', () => {
    const result = resolveConflicts(
      { operation: 'RESOLVE_CONFLICTS' },
      snapshot([task({ id: 'a' })], [event({ id: 's1', sessionOf: 'a' })]),
    );
    expect(result.status).toBe('nothing-to-do');
    expect(result.canApply).toBe(false);
  });

  it('proposes moving a session that overlaps a lecture', () => {
    const lecture = event({ id: 'lecture', title: 'Lecture', startMinutes: 540, endMinutes: 660 });
    const clash = event({ id: 's1', sessionOf: 'a', startMinutes: 600, endMinutes: 660 });
    const result = resolveConflicts(
      { operation: 'RESOLVE_CONFLICTS' },
      snapshot([task({ id: 'a' })], [lecture, clash]),
    );
    expect(result.status).toBe('success');
    expect(result.fixes).toHaveLength(1);
    expect(result.fixes[0].kind).toBe('move');
    expect(result.fixes[0].to?.startMinutes).toBeGreaterThanOrEqual(660);
  });

  it('never proposes moving a fixed event', () => {
    const lecture = event({ id: 'lecture', title: 'Lecture', startMinutes: 540, endMinutes: 660 });
    const clash = event({ id: 's1', sessionOf: 'a', startMinutes: 600, endMinutes: 660 });
    const result = resolveConflicts(
      { operation: 'RESOLVE_CONFLICTS' },
      snapshot([task({ id: 'a' })], [lecture, clash]),
    );
    expect(result.fixes.every(fix => fix.eventId !== 'lecture')).toBe(true);
  });

  it('keeps the session the same length', () => {
    const lecture = event({ id: 'lecture', startMinutes: 540, endMinutes: 660 });
    const clash = event({ id: 's1', sessionOf: 'a', startMinutes: 600, endMinutes: 690 });
    const result = resolveConflicts(
      { operation: 'RESOLVE_CONFLICTS' },
      snapshot([task({ id: 'a', durationMinutes: 90 })], [lecture, clash]),
    );
    const fix = result.fixes[0];
    expect(fix.to!.endMinutes - fix.to!.startMinutes).toBe(90);
  });

  it('does not propose a slot after the task deadline', () => {
    const late = event({ id: 'lecture', startMinutes: 540, endMinutes: 1200 });
    const clash = event({ id: 's1', sessionOf: 'a', startMinutes: 600, endMinutes: 660 });
    const result = resolveConflicts(
      { operation: 'RESOLVE_CONFLICTS' },
      snapshot([task({ id: 'a', dueDate: TODAY })], [late, clash]),
    );
    if (result.fixes.length) {
      expect(result.fixes[0].to!.date <= TODAY).toBe(true);
    } else {
      expect(result.manual.length).toBeGreaterThan(0);
    }
  });

  it('asks the student about a fixed-versus-fixed overlap', () => {
    const first = event({ id: 'lecture-a', title: 'Lecture A', startMinutes: 540, endMinutes: 660 });
    const second = event({ id: 'lecture-b', title: 'Lecture B', startMinutes: 600, endMinutes: 720 });
    const result = resolveConflicts(
      { operation: 'RESOLVE_CONFLICTS' },
      snapshot([], [first, second]),
    );
    // Neither is a session, so there is no session to move: it is reported.
    expect(result.status === 'nothing-to-do' || result.manual.length > 0).toBe(true);
  });

  it('asks about a session whose task was deleted', () => {
    const orphan = event({ id: 's1', sessionOf: 'ghost' });
    const result = resolveConflicts({ operation: 'RESOLVE_CONFLICTS' }, snapshot([], [orphan]));
    expect(result.status).toBe('no-options');
    expect(result.manual[0].action).toContain('no longer exists');
  });

  it('asks about a session for a completed task', () => {
    const done = event({ id: 's1', sessionOf: 'a' });
    const result = resolveConflicts(
      { operation: 'RESOLVE_CONFLICTS' },
      snapshot([task({ id: 'a', completed: true })], [done]),
    );
    expect(result.manual.some(fix => fix.code === 'COMPLETED_TASK_SCHEDULED')).toBe(true);
  });

  it('finds the earliest clear slot and skips the session itself', () => {
    const clash = event({ id: 's1', sessionOf: 'a', startMinutes: 600, endMinutes: 660 });
    const slot = findEarliestFreeSlot({
      session: { id: 's1', taskId: 'a', date: TODAY, startMinutes: 600, endMinutes: 660 },
      events: [clash],
      preferences: PREF,
      deadline: '2026-11-27',
      today: TODAY,
    });
    expect(slot).not.toBeNull();
    expect(slot!.startMinutes).toBe(540);
  });

  it('returns nothing when no window exists at all', () => {
    const slot = findEarliestFreeSlot({
      session: { id: 's1', taskId: 'a', date: TODAY, startMinutes: 600, endMinutes: 660 },
      events: [],
      preferences: { ...PREF, availableDays: [6, 7] },
      deadline: TODAY,
      today: TODAY,
    });
    expect(slot).toBeNull();
  });
});

/* --------------------------------- add task -------------------------------- */

describe('add a new task', () => {
  it('asks for the missing details instead of inventing them', () => {
    const result = addTask({ operation: 'ADD_TASK', draft: { title: '' } }, snapshot([]));
    expect(result.status).toBe('needs-input');
    expect(result.missing).toContain('A title');
    expect(result.missing).toContain('How long it will take');
    expect(result.canApply).toBe(false);
  });

  it('reports every problem at once', () => {
    const { missing, errors } = validateDraft({ title: '', dueDate: '2026-02-31' }, TODAY);
    expect(missing).toContain('A title');
    expect(errors.length).toBeGreaterThan(0);
  });

  it('rejects a deadline in the past', () => {
    const result = addTask(
      { operation: 'ADD_TASK', draft: { title: 'Essay', dueDate: '2026-11-01', durationMinutes: 60 } },
      snapshot([]),
    );
    expect(result.status).toBe('failed');
    expect(result.errors[0]).toContain('past');
  });

  it('rejects an earliest start after the deadline', () => {
    const result = addTask(
      {
        operation: 'ADD_TASK',
        draft: { title: 'Essay', dueDate: '2026-11-25', earliestStart: '2026-11-28', durationMinutes: 60 },
      },
      snapshot([]),
    );
    expect(result.status).toBe('failed');
    expect(result.errors[0]).toContain('after the deadline');
  });

  it('rejects an impossible duration', () => {
    const result = addTask(
      { operation: 'ADD_TASK', draft: { title: 'Essay', dueDate: '2026-11-27', durationMinutes: 5000 } },
      snapshot([]),
    );
    expect(result.status).toBe('failed');
  });

  it('creates a valid task and proposes a time', () => {
    const result = addTask(
      { operation: 'ADD_TASK', draft: { title: 'Biology essay', dueDate: '2026-11-26', durationMinutes: 90 } },
      snapshot([]),
    );
    expect(result.status).toBe('success');
    expect(result.task?.title).toBe('Biology essay');
    expect(result.proposedSessions).toHaveLength(1);
    expect(result.canApply).toBe(true);
  });

  it('still creates the task when no time fits', () => {
    const blocked = event({ id: 'block', startMinutes: 480, endMinutes: 1260 });
    const result = addTask(
      { operation: 'ADD_TASK', draft: { title: 'Essay', dueDate: TODAY, durationMinutes: 90 } },
      snapshot([], [blocked]),
    );
    expect(result.status).toBe('no-options');
    expect(result.task).not.toBeNull();
    expect(result.canApply).toBe(true);
  });

  it('can skip placement entirely', () => {
    const result = addTask(
      { operation: 'ADD_TASK', draft: { title: 'Essay', dueDate: '2026-11-27', durationMinutes: 60 }, scheduleIt: false },
      snapshot([]),
    );
    expect(result.status).toBe('success');
    expect(result.proposedSessions).toEqual([]);
  });

  it('trims surrounding spaces and rejects an over-long title', () => {
    const clean = validateDraft(
      { title: '   Biology essay   ', dueDate: '2026-11-27', durationMinutes: 30 },
      TODAY,
    );
    expect(clean.task?.title).toBe('Biology essay');

    const tooLong = validateDraft(
      { title: 'x'.repeat(200), dueDate: '2026-11-27', durationMinutes: 30 },
      TODAY,
    );
    expect(tooLong.ok).toBe(false);
    expect(tooLong.errors[0]).toContain('120');
  });

  it('offers a sensible blank draft', () => {
    const draft = blankDraft(TODAY);
    expect(draft.dueDate).toBe('2026-11-30');
    expect(draft.durationMinutes).toBeUndefined();
  });

  it('validates requests', () => {
    expect(validateAddTaskRequest({ operation: 'ADD_TASK', draft: {} }).ok).toBe(true);
    expect(validateAddTaskRequest({ operation: 'ADD_TASK' }).ok).toBe(false);
    expect(validateAddTaskRequest({ operation: 'NOPE', draft: {} }).ok).toBe(false);
  });
});

/* -------------------------------- preferences ------------------------------ */

describe('preferences', () => {
  it('accepts a sensible change and summarises it', () => {
    const result = updatePreferences({ operation: 'PREFERENCES', changes: { bufferMinutes: 15 } }, PREF);
    expect(result.status).toBe('success');
    expect(result.preferences.bufferMinutes).toBe(15);
    expect(result.explanation).toContain('buffer');
  });

  it('keeps unmentioned settings', () => {
    const result = updatePreferences({ operation: 'PREFERENCES', changes: { bufferMinutes: 20 } }, PREF);
    expect(result.preferences.earliestStartMinutes).toBe(PREF.earliestStartMinutes);
    expect(result.preferences.availableDays).toEqual(PREF.availableDays);
  });

  it('rejects a working day that ends before it starts', () => {
    const result = updatePreferences(
      { operation: 'PREFERENCES', changes: { earliestStartMinutes: 900, latestEndMinutes: 600 } },
      PREF,
    );
    expect(result.status).toBe('invalid');
    expect(result.fieldErrors.latestEndMinutes).toContain('end after it starts');
  });

  it('rejects a longest session shorter than the shortest', () => {
    const result = updatePreferences(
      { operation: 'PREFERENCES', changes: { minSessionMinutes: 90, maxSessionMinutes: 30 } },
      PREF,
    );
    expect(result.status).toBe('invalid');
  });

  it('rejects an empty set of available days', () => {
    const result = updatePreferences({ operation: 'PREFERENCES', changes: { availableDays: [] } }, PREF);
    expect(result.status).toBe('invalid');
    expect(result.fieldErrors.availableDays).toContain('at least one');
  });

  it('rejects unknown weekday numbers', () => {
    const result = updatePreferences({ operation: 'PREFERENCES', changes: { availableDays: [0, 8] } }, PREF);
    expect(result.status).toBe('invalid');
  });

  it('rejects an unknown mode', () => {
    const result = updatePreferences(
      { operation: 'PREFERENCES', changes: { schedulingMode: 'chaos' as never } },
      PREF,
    );
    expect(result.status).toBe('invalid');
  });

  it('returns the previous settings when a change is rejected', () => {
    const result = updatePreferences(
      { operation: 'PREFERENCES', changes: { earliestStartMinutes: 1200, latestEndMinutes: 600 } },
      PREF,
    );
    expect(result.preferences.earliestStartMinutes).toBe(PREF.earliestStartMinutes);
  });

  it('says so when nothing actually changed', () => {
    const result = updatePreferences({ operation: 'PREFERENCES', changes: { bufferMinutes: PREF.bufferMinutes } }, PREF);
    expect(result.status).toBe('success');
    expect(result.explanation).toBe('No settings changed.');
  });

  it('summarises settings in plain language', () => {
    const summary = summarize(PREF).join(' ');
    expect(summary).toContain('9:00 AM');
    expect(summary).toContain('8:00 PM');
    expect(summary).toContain('Mon');
    expect(summary).toContain('30–120');
    expect(summary).toContain('300 minutes');
  });

  it('validates requests', () => {
    expect(validatePreferencesRequest({ operation: 'PREFERENCES', changes: {} }).ok).toBe(true);
    expect(validatePreferencesRequest({ operation: 'PREFERENCES' }).ok).toBe(false);
  });
});
