import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PREFERENCES,
  type SchedulingEvent,
  type SchedulingPreferences,
  type SchedulingTask,
} from '../src/lib/computer/types';
import {
  checkWeekPlan,
  greedyStrategy,
  planWeek,
  weekRange,
} from '../src/lib/computer/engines/optimizer';
import { optimizeWeek, validateWeekRequest } from '../src/lib/computer/commands/optimize-week';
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
  date: '2026-11-24',
  startMinutes: 600,
  endMinutes: 660,
  ...overrides,
});

let counter = 0;
const makeId = (taskId: string, index: number) => `s-${taskId}-${index}-${counter++}`;

const snapshot = (
  tasks: SchedulingTask[],
  events: SchedulingEvent[] = [],
  preferences: Partial<SchedulingPreferences> = PREF,
): PlannerSnapshot => ({ tasks, events, preferences, today: TODAY });

const overlapping = (sessions: Array<{ date: string; startMinutes: number; endMinutes: number }>) => {
  const clashes: string[] = [];
  for (let index = 0; index < sessions.length; index += 1) {
    for (let other = index + 1; other < sessions.length; other += 1) {
      const a = sessions[index];
      const b = sessions[other];
      if (a.date !== b.date) continue;
      if (a.startMinutes < b.endMinutes && b.startMinutes < a.endMinutes) {
        clashes.push(`${a.date} ${a.startMinutes}-${a.endMinutes} vs ${b.startMinutes}-${b.endMinutes}`);
      }
    }
  }
  return clashes;
};

/* -------------------------------- week range ------------------------------- */

describe('week range', () => {
  it('starts on Monday by default', () => {
    const range = weekRange('2026-11-25'); // Wednesday
    expect(range).toEqual({ startDate: '2026-11-23', endDate: '2026-11-29' });
  });

  it('can start on Sunday', () => {
    const range = weekRange('2026-11-25', 'sunday');
    expect(range).toEqual({ startDate: '2026-11-22', endDate: '2026-11-28' });
  });

  it('treats Sunday as the last day of the week, not the first', () => {
    expect(weekRange('2026-11-29')).toEqual({ startDate: '2026-11-23', endDate: '2026-11-29' });
  });

  it('handles a date in the middle of a month boundary', () => {
    expect(weekRange('2026-12-01')).toEqual({ startDate: '2026-11-30', endDate: '2026-12-06' });
  });
});

/* ------------------------------- plan a week ------------------------------- */

describe('weekly planner', () => {
  const plan = (tasks: SchedulingTask[], events: SchedulingEvent[] = [], preferences = PREF) =>
    planWeek({ tasks, events, preferences, today: TODAY, makeId });

  it('places a single task and reports it as complete', () => {
    const result = plan([task({ id: 'a' })]);
    expect(result.sessions).toHaveLength(1);
    expect(result.unscheduled).toEqual([]);
    expect(result.minutesPlaced).toBe(60);
    expect(result.byDate).toHaveLength(1);
  });

  it('places every ready task in a light week', () => {
    const result = plan([
      task({ id: 'a', durationMinutes: 60 }),
      task({ id: 'b', durationMinutes: 90 }),
      task({ id: 'c', durationMinutes: 30 }),
    ]);
    expect(result.sessions).toHaveLength(3);
    expect(result.unscheduled).toEqual([]);
    expect(result.minutesPlaced).toBe(180);
  });

  it('never double-books two tasks', () => {
    const result = plan([
      task({ id: 'a', durationMinutes: 180 }),
      task({ id: 'b', durationMinutes: 180 }),
      task({ id: 'c', durationMinutes: 180 }),
    ]);
    expect(result.sessions.length).toBeGreaterThan(1);
    expect(overlapping(result.sessions)).toEqual([]);
  });

  it('never places a session on top of a fixed commitment', () => {
    const events = [
      event({ id: 'lecture', date: '2026-11-23', startMinutes: 540, endMinutes: 720 }),
      event({ id: 'lab', date: '2026-11-24', startMinutes: 540, endMinutes: 720 }),
    ];
    const result = plan([task({ id: 'a', durationMinutes: 120 })], events);
    for (const session of result.sessions) {
      for (const fixed of events) {
        if (session.date !== fixed.date) continue;
        const clash = session.startMinutes < fixed.endMinutes && fixed.startMinutes < session.endMinutes;
        expect(clash).toBe(false);
      }
    }
  });

  it('respects a deadline later in the week', () => {
    const result = plan([task({ id: 'a', dueDate: '2026-11-24' })]);
    expect(result.sessions.every(session => session.date <= '2026-11-24')).toBe(true);
  });

  it('never plans after the deadline, even when the week has room', () => {
    const result = plan([task({ id: 'a', dueDate: '2026-11-23', durationMinutes: 600 })]);
    expect(result.sessions.every(session => session.date === '2026-11-23')).toBe(true);
  });

  it('stops at the end of the planned week', () => {
    const result = plan([task({ id: 'a', dueDate: '2026-12-31', durationMinutes: 1200 })]);
    expect(result.sessions.every(session => session.date <= result.endDate)).toBe(true);
  });

  it('splits work across days rather than filling one day', () => {
    const result = plan([task({ id: 'a', durationMinutes: 400, splittable: true })]);
    expect(result.byDate.length).toBeGreaterThan(1);
  });

  it('reports a task that cannot fit at all', () => {
    const preferences = { ...PREF, bufferMinutes: 0 };
    const busy = weekRange(TODAY);
    const events = [event({ id: 'block', date: '2026-11-23', startMinutes: 480, endMinutes: 1260 })];
    const result = planWeek({
      tasks: [task({ id: 'a', durationMinutes: 600, dueDate: '2026-11-23' })],
      events,
      preferences,
      today: TODAY,
      startDate: '2026-11-23',
      endDate: '2026-11-23',
      makeId,
    });
    void busy;
    expect(result.sessions).toEqual([]);
    expect(result.unscheduled).toHaveLength(1);
    expect(result.unscheduled[0].suggestion).toBeTruthy();
  });

  it('explains partial placement honestly', () => {
    const result = planWeek({
      tasks: [task({ id: 'a', durationMinutes: 600, dueDate: '2026-11-23', splittable: true })],
      events: [],
      preferences: { ...PREF, maxDailyMinutes: 120 },
      today: TODAY,
      startDate: '2026-11-23',
      endDate: '2026-11-23',
      makeId,
    });
    expect(result.minutesPlaced).toBe(120);
    expect(result.unscheduled[0].reason).toContain('still need a home');
  });

  it('skips completed tasks and says so', () => {
    const result = plan([task({ id: 'a', completed: true })]);
    expect(result.sessions).toEqual([]);
    expect(result.skipped.map(entry => entry.taskId)).toEqual(['a']);
  });

  it('skips tasks that are already fully scheduled', () => {
    const result = plan(
      [task({ id: 'a', durationMinutes: 60 })],
      [event({ id: 's1', sessionOf: 'a', date: '2026-11-24' })],
    );
    expect(result.sessions).toEqual([]);
    expect(result.skipped.map(entry => entry.taskId)).toEqual(['a']);
  });

  it('places only the outstanding part of a partly scheduled task', () => {
    const result = plan(
      [task({ id: 'a', durationMinutes: 120 })],
      [event({ id: 's1', sessionOf: 'a', date: '2026-11-24', startMinutes: 600, endMinutes: 660 })],
    );
    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0].endMinutes - result.sessions[0].startMinutes).toBe(60);
  });

  it('reports a task whose deadline has already passed', () => {
    const result = plan([task({ id: 'a', dueDate: '2026-11-20' })]);
    expect(result.sessions).toEqual([]);
    expect(result.unscheduled[0].reason).toContain('before this week starts');
  });

  it('respects unavailable weekdays', () => {
    const weekendOnly = { ...PREF, availableDays: [6, 7] };
    const result = plan([task({ id: 'a', dueDate: '2026-11-29' })], [], weekendOnly);
    expect(result.sessions.every(session => ['2026-11-28', '2026-11-29'].includes(session.date))).toBe(true);
  });

  it('keeps within the daily workload limit', () => {
    const result = plan(
      [task({ id: 'a', durationMinutes: 300, splittable: true })],
      [],
      { ...PREF, maxDailyMinutes: 60 },
    );
    for (const day of result.byDate) expect(day.minutes).toBeLessThanOrEqual(60);
  });

  it('gives every session a reason drawn from the real slot', () => {
    const result = plan([task({ id: 'a' })]);
    expect(result.sessions[0].reason).toContain('free minutes');
    expect(result.sessions[0].title).toBe('a');
  });

  it('is deterministic across runs', () => {
    counter = 0;
    const first = plan([task({ id: 'a' }), task({ id: 'b', durationMinutes: 90 })]);
    counter = 0;
    const second = plan([task({ id: 'a' }), task({ id: 'b', durationMinutes: 90 })]);
    const shape = (result: typeof first) =>
      result.sessions.map(session => `${session.taskId}@${session.date}:${session.startMinutes}-${session.endMinutes}`);
    expect(shape(first)).toEqual(shape(second));
  });

  it('orders work by priority through the strategy', () => {
    const ordered = greedyStrategy.order(
      [
        { task: task({ id: 'low', priority: 'low', dueDate: '2026-11-27' }), classification: 'ready', splittable: false, overdue: false, scheduledMinutes: 0, remainingMinutes: 60, sessionMinutes: 60, reason: '' },
        { task: task({ id: 'urgent', priority: 'high', dueDate: '2026-11-23' }), classification: 'ready', splittable: false, overdue: false, scheduledMinutes: 0, remainingMinutes: 60, sessionMinutes: 60, reason: '' },
      ] as Parameters<typeof greedyStrategy.order>[0],
      PREF,
      TODAY,
    );
    expect(ordered[0].task.id).toBe('urgent');
  });

  it('works with an empty planner', () => {
    const result = plan([]);
    expect(result.sessions).toEqual([]);
    expect(result.unscheduled).toEqual([]);
  });
});

/* ------------------------------- week checks ------------------------------- */

describe('week checking', () => {
  it('accepts a plan the optimizer produced', () => {
    const tasks = [task({ id: 'a' }), task({ id: 'b', durationMinutes: 90 })];
    const plan = planWeek({ tasks, events: [], preferences: PREF, today: TODAY, makeId });
    const check = checkWeekPlan({ plan, events: [], tasks, preferences: PREF, today: TODAY });
    expect(check.valid).toBe(true);
    expect(check.errors).toEqual([]);
  });

  it('rejects a plan that double-books, because it is checked independently', () => {
    const tasks = [task({ id: 'a', durationMinutes: 120 }), task({ id: 'b', durationMinutes: 120 })];
    const plan = planWeek({ tasks, events: [], preferences: PREF, today: TODAY, makeId });
    // Forcibly corrupt the plan: this is what a buggy strategy would produce.
    const corrupted = {
      ...plan,
      sessions: [
        { ...plan.sessions[0], id: 'x1' },
        { ...plan.sessions[0], id: 'x2', taskId: tasks[1].id },
      ],
    };
    const check = checkWeekPlan({ plan: corrupted, events: [], tasks, preferences: PREF, today: TODAY });
    expect(check.valid).toBe(false);
    expect(check.errors.join(' ')).toContain('overlap');
  });
});

/* ------------------------------ the command ------------------------------- */

describe('optimize my week', () => {
  it('returns a checked plan for a normal week', () => {
    const result = optimizeWeek({ operation: 'OPTIMIZE_WEEK' }, snapshot([task({ id: 'a' })]), makeId);
    expect(result.status).toBe('success');
    expect(result.canApply).toBe(true);
    expect(result.proposedSessions).toHaveLength(1);
    expect(result.explanation).toContain('session');
  });

  it('says there is nothing to do on an empty planner', () => {
    const result = optimizeWeek({ operation: 'OPTIMIZE_WEEK' }, snapshot([]), makeId);
    expect(result.status).toBe('nothing-to-do');
    expect(result.canApply).toBe(false);
    expect(result.explanation).toContain('nothing ready');
  });

  it('reports when tasks exist but none can be placed', () => {
    const result = optimizeWeek(
      { operation: 'OPTIMIZE_WEEK' },
      snapshot(
        [task({ id: 'a', durationMinutes: 600, dueDate: '2026-11-23' })],
        [event({ id: 'block', date: '2026-11-23', startMinutes: 480, endMinutes: 1260 })],
      ),
      makeId,
    );
    expect(result.status).toBe('no-options');
    expect(result.canApply).toBe(false);
    expect(result.plan?.unscheduled).toHaveLength(1);
  });

  it('reports nothing to add when everything is already scheduled', () => {
    const result = optimizeWeek(
      { operation: 'OPTIMIZE_WEEK' },
      snapshot([task({ id: 'a', durationMinutes: 60 })], [event({ id: 's1', sessionOf: 'a', date: '2026-11-24' })]),
      makeId,
    );
    expect(result.status).toBe('no-options');
    expect(result.explanation).toContain('already scheduled');
  });

  it('plans the week containing today by default', () => {
    const result = optimizeWeek({ operation: 'OPTIMIZE_WEEK' }, snapshot([task({ id: 'a' })]), makeId);
    expect(result.plan?.startDate).toBe('2026-11-23');
    expect(result.plan?.endDate).toBe('2026-11-29');
  });

  it('accepts an explicit window', () => {
    const result = optimizeWeek(
      { operation: 'OPTIMIZE_WEEK', startDate: '2026-11-30', endDate: '2026-12-06' },
      snapshot([task({ id: 'a', dueDate: '2026-12-20' })]),
      makeId,
    );
    expect(result.status).toBe('success');
    expect(result.proposedSessions.every(session => session.date >= '2026-11-30')).toBe(true);
  });

  it('rejects a reversed window instead of guessing', () => {
    const result = optimizeWeek(
      { operation: 'OPTIMIZE_WEEK', startDate: '2026-12-06', endDate: '2026-11-30' },
      snapshot([task({ id: 'a' })]),
      makeId,
    );
    expect(result.status).toBe('failed');
    expect(result.canApply).toBe(false);
  });

  it('reports partially placed work in the summary', () => {
    const result = optimizeWeek(
      { operation: 'OPTIMIZE_WEEK', startDate: '2026-11-23', endDate: '2026-11-23' },
      snapshot(
        [task({ id: 'a', durationMinutes: 600, dueDate: '2026-11-23', splittable: true })],
        [],
        { ...PREF, maxDailyMinutes: 120 },
      ),
      makeId,
    );
    expect(result.status).toBe('success');
    expect(result.explanation).toContain('could not be fully fitted');
    expect(result.canApply).toBe(true);
  });

  it('refuses a long task that cannot be split rather than shortening it silently', () => {
    const result = optimizeWeek(
      { operation: 'OPTIMIZE_WEEK', startDate: '2026-11-23', endDate: '2026-11-23' },
      snapshot([task({ id: 'a', durationMinutes: 600, dueDate: '2026-11-23' })], [], { ...PREF, maxDailyMinutes: 120 }),
      makeId,
    );
    expect(result.status).toBe('no-options');
    expect(result.plan?.unscheduled[0].reason).toContain('No usable gap');
  });
});

describe('optimize week request validation', () => {
  it('rejects the wrong operation', () => {
    expect(validateWeekRequest({ operation: 'FIND_SUITABLE_TIME' }).ok).toBe(false);
  });

  it('rejects malformed dates', () => {
    expect(validateWeekRequest({ operation: 'OPTIMIZE_WEEK', startDate: '2026-13-01' }).ok).toBe(false);
  });

  it('rejects an unknown week start', () => {
    expect(validateWeekRequest({ operation: 'OPTIMIZE_WEEK', weekStart: 'friday' }).ok).toBe(false);
  });

  it('accepts a valid request', () => {
    expect(validateWeekRequest({ operation: 'OPTIMIZE_WEEK', weekStart: 'sunday' }).ok).toBe(true);
  });
});
